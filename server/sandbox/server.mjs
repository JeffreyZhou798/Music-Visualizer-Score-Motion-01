import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {timingSafeEqual} from 'node:crypto';
import {fileURLToPath} from 'node:url';
// This file runs inside the Vercel Sandbox with plain Node.js and therefore
// keeps its FFmpeg helpers inline (no TypeScript import). Keep them in sync
// with server/ffmpeg.ts, which is covered by Vitest.
const SUPPORTED_FPS = [30, 60];

function proResArguments(input, output, fps, duration) {
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('录制时长无效。');
  if (!SUPPORTED_FPS.includes(fps)) throw new Error('无效的录制帧率。');
  return [
    '-hide_banner', '-loglevel', 'error', '-nostdin', '-y',
    '-c:v', 'libvpx-vp9', '-i', input,
    '-map', '0:v:0', '-map', '0:a:0?',
    '-vf', `fps=${fps},format=yuva444p10le,tpad=stop_mode=clone:stop=-1`,
    '-af', 'apad', '-t', String(duration),
    '-c:v', 'prores_ks', '-profile:v', '4', '-alpha_bits', '16', '-vendor', 'apl0',
    '-c:a', 'pcm_s16le', '-progress', 'pipe:1', '-nostats', output,
  ];
}

function packetTimelineArguments(input) {
  return ['-v', 'error', '-show_entries', 'packet=pts_time,duration_time', '-of', 'csv=p=0', input];
}

function streamProbeArguments(output) {
  return ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,profile,pix_fmt', '-of', 'default=nw=1', output];
}

function alphaCheckArguments(output) {
  return ['-v', 'error', '-i', output, '-vf', 'alphaextract,signalstats,metadata=print:file=-', '-frames:v', '1', '-f', 'null', '-'];
}

function parsePacketTimeline(csv) {
  let duration = 0;
  for (const line of String(csv).split(/\r?\n/)) {
    const [startText, lengthText] = line.split(',');
    const start = Number(startText);
    if (!Number.isFinite(start)) continue;
    const length = Number(lengthText);
    duration = Math.max(duration, start + (Number.isFinite(length) ? length : 0));
  }
  return duration;
}

function parseStreamProbe(text) {
  const info = {};
  for (const line of String(text).split(/\r?\n/)) {
    const separator = line.indexOf('=');
    if (separator < 0) continue;
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim();
    if (!value) continue;
    if (key === 'codec_name') info.codecName = value;
    else if (key === 'profile') info.profile = value;
    else if (key === 'pix_fmt') info.pixFmt = value;
  }
  return info;
}

function parseAlphaSignalStats(text) {
  const content = String(text);
  const yMin = content.match(/lavfi\.signalstats\.YMIN=(\d+)/) || content.match(/YMIN=(\d+)/);
  const yMax = content.match(/lavfi\.signalstats\.YMAX=(\d+)/) || content.match(/YMAX=(\d+)/);
  const result = {};
  if (yMin) result.alphaMin = Number(yMin[1]);
  if (yMax) result.alphaMax = Number(yMax[1]);
  return result;
}

function parseOrigins(value) {
  return String(value || '').split(',').map(item => item.trim().replace(/\/+$/, '')).filter(Boolean);
}

function safeEqualText(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && timingSafeEqual(left, right);
}

function sanitizeDownloadName(value) {
  const cleaned = String(value || 'transparent.mov').replace(/[\r\n"\\/]/g, '_').trim().slice(0, 160);
  return cleaned || 'transparent.mov';
}

/**
 * Create the HTTP job service that runs inside the Vercel Sandbox.
 * Dependencies such as spawnFn and statFn are injectable for node:test.
 */
export function createJobServer(options = {}) {
  const token = options.token ?? process.env.MOV_JOB_TOKEN;
  if (!token || token.length < 8) throw new Error('MOV_JOB_TOKEN 缺失或过短。');
  const workDir = options.workDir ?? process.env.MOV_WORK_DIR ?? path.join(process.cwd(), 'mov-job');
  const allowedOrigins = options.allowedOrigins ?? parseOrigins(process.env.PUBLIC_SITE_ORIGIN);
  const maxInputBytes = Number(options.maxInputBytes ?? process.env.MOV_MAX_INPUT_BYTES) || 600 * 1024 * 1024;
  const maxOutputBytes = Number(options.maxOutputBytes ?? process.env.MOV_MAX_OUTPUT_BYTES) || 8 * 1024 ** 3;
  const maxSecondsByFps = options.maxSecondsByFps ?? {
    30: Number(process.env.MOV_MAX_SECONDS_30) || 300,
    60: Number(process.env.MOV_MAX_SECONDS_60) || 180,
  };
  const ffmpegPath = options.ffmpegPath ?? 'ffmpeg';
  const ffprobePath = options.ffprobePath ?? 'ffprobe';
  const spawnFn = options.spawnFn ?? spawn;
  const statFn = options.statFn ?? (target => fs.promises.stat(target));
  const outputMonitorIntervalMs = options.outputMonitorIntervalMs ?? 1000;
  const cleanupDelayMs = options.cleanupDelayMs ?? 60_000;
  const exitOnCleanup = options.exitOnCleanup ?? false;

  fs.mkdirSync(workDir, {recursive: true});
  const inputPath = path.join(workDir, 'capture.webm');
  const outputPath = path.join(workDir, 'out.mov');
  const partPath = index => path.join(workDir, `capture.part.${index}`);

  const state = {
    phase: 'uploading',
    seconds: 0,
    bytes: 0,
    inputBytes: 0,
    error: null,
    probe: null,
    fps: null,
    duration: 0,
    fileSent: false,
  };
  const sentRanges = [];
  const parts = new Map();
  let totalBytes = 0;
  let canceled = false;
  let activeChild = null;
  let cleanupTimer = null;

  const cleanupFiles = async () => {
    if (cleanupTimer) { clearTimeout(cleanupTimer); cleanupTimer = null; }
    await fs.promises.rm(workDir, {recursive: true, force: true}).catch(() => {});
  };

  const scheduleCleanup = () => {
    if (cleanupTimer) clearTimeout(cleanupTimer);
    cleanupTimer = setTimeout(() => {
      cleanupTimer = null;
      void cleanupFiles().finally(() => { if (exitOnCleanup) process.exit(0); });
    }, cleanupDelayMs);
    cleanupTimer.unref?.();
  };

  // A download may use multiple Range requests and pause between them. Mark
  // completion only when the union of fully delivered ranges covers the file.
  const markFileRangeSent = (start, end, totalSize) => {
    if (state.fileSent) return;
    sentRanges.push([start, end]);
    sentRanges.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const range of sentRanges) {
      const last = merged[merged.length - 1];
      if (!last || range[0] > last[1] + 1) merged.push([range[0], range[1]]);
      else last[1] = Math.max(last[1], range[1]);
    }
    let covered = 0;
    for (const [from, to] of merged) covered += to - from + 1;
    if (covered >= totalSize) {
      state.fileSent = true;
      scheduleCleanup();
    }
  };

  const corsHeaders = origin => {
    if (!origin || !allowedOrigins.includes(origin)) return {};
    return {'Access-Control-Allow-Origin': origin, 'Vary': 'Origin'};
  };

  const sendJson = (res, status, data, origin) => {
    if (res.headersSent) return;
    const body = JSON.stringify(data);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Length': Buffer.byteLength(body),
      ...corsHeaders(origin),
    });
    res.end(body);
  };

  const authorized = (req, url, allowQueryToken = false) => {
    if (allowQueryToken) {
      const queryToken = url.searchParams.get('token');
      if (queryToken && safeEqualText(queryToken, token)) return true;
    }
    const header = req.headers.authorization || '';
    const match = /^Bearer\s+(.+)$/i.exec(header);
    return Boolean(match && safeEqualText(match[1], token));
  };

  const readBody = async req => {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buffer.length;
      if (size > maxInputBytes) throw Object.assign(new Error('录制数据超过上传上限。'), {status: 413});
      chunks.push(buffer);
    }
    return Buffer.concat(chunks);
  };

  const mergeParts = async count => {
    await fs.promises.rm(inputPath, {force: true});
    const out = fs.createWriteStream(inputPath, {flags: 'w'});
    const finished = new Promise((resolve, reject) => {
      out.once('finish', resolve);
      out.once('error', reject);
    });
    for (let index = 0; index < count; index += 1) {
      const input = fs.createReadStream(partPath(index));
      for await (const chunk of input) {
        if (!out.write(chunk)) await once(out, 'drain');
      }
    }
    out.end();
    await finished;
  };

  const runCapture = (cmd, args) => new Promise((resolve, reject) => {
    let child;
    try {
      child = spawnFn(cmd, args, {stdio: ['ignore', 'pipe', 'pipe']});
    } catch (error) {
      reject(error);
      return;
    }
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', chunk => { stdout += String(chunk); });
    child.stderr?.on('data', chunk => { stderr += String(chunk); });
    let settled = false;
    const fail = error => { if (!settled) { settled = true; reject(error); } };
    child.once('error', fail);
    child.once('close', code => {
      if (settled) return;
      settled = true;
      if (code === 0) resolve({stdout, stderr});
      else reject(new Error(stderr.trim().split('\n').slice(-1)[0] || `${cmd} 退出码 ${code}`));
    });
  });

  const probeOutput = async () => {
    const info = await runCapture(ffprobePath, streamProbeArguments(outputPath));
    const parsed = parseStreamProbe(`${info.stdout}\n${info.stderr}`);
    const alpha = await runCapture(ffmpegPath, alphaCheckArguments(outputPath));
    const stats = parseAlphaSignalStats(`${alpha.stdout}\n${alpha.stderr}`);
    return {
      codecName: parsed.codecName,
      profile: parsed.profile,
      pixFmt: parsed.pixFmt,
      alphaMin: stats.alphaMin,
      alphaMax: stats.alphaMax,
    };
  };

  const runEncode = async fps => {
    try {
      const timeline = await runCapture(ffprobePath, packetTimelineArguments(inputPath));
      const duration = parsePacketTimeline(timeline.stdout);
      if (!duration) throw new Error('录制视频没有可用的时间轴。');
      const maxSeconds = Number(maxSecondsByFps[String(fps)] ?? maxSecondsByFps[fps] ?? 0);
      if (maxSeconds > 0 && duration > maxSeconds) {
        throw new Error(`录制时长 ${duration.toFixed(1)} 秒超过 ${fps} fps 上限 ${maxSeconds} 秒。`);
      }
      state.duration = duration;
      const child = spawnFn(ffmpegPath, proResArguments(inputPath, outputPath, fps, duration), {stdio: ['ignore', 'pipe', 'pipe']});
      activeChild = child;
      let stderr = '';
      let pending = '';
      let overflow = false;
      child.stderr?.on('data', chunk => { stderr = (stderr + String(chunk)).slice(-2000); });
      child.stdout?.on('data', chunk => {
        if (overflow) return;
        pending += String(chunk);
        const lines = pending.split('\n');
        pending = lines.pop() || '';
        for (const line of lines) {
          if (line.startsWith('out_time_us=')) {
            const us = Number(line.slice(12));
            if (Number.isFinite(us)) state.seconds = Math.max(0, us / 1e6);
          }
        }
      });
      const closed = new Promise(resolve => {
        let settled = false;
        const finish = value => { if (!settled) { settled = true; resolve(value); } };
        child.once('error', error => finish({code: null, signal: null, error}));
        child.once('close', (code, signal) => finish({code, signal, error: null}));
      });
      const monitor = setInterval(async () => {
        try {
          const info = await statFn(outputPath);
          if (info && info.size > maxOutputBytes) {
            overflow = true;
            try { child.kill('SIGKILL'); } catch { /* already gone */ }
          }
        } catch { /* output not created yet */ }
      }, outputMonitorIntervalMs);
      monitor.unref?.();
      const result = await closed;
      clearInterval(monitor);
      activeChild = null;
      if (canceled) return;
      if (result.error) throw new Error(`无法启动 FFmpeg：${result.error.message || String(result.error)}`);
      if (overflow) throw new Error(`输出文件超过上限 ${maxOutputBytes} 字节，已停止转码。`);
      if (result.code !== 0) {
        const detail = stderr.trim().split('\n').slice(-1)[0];
        throw new Error(`FFmpeg 转码失败${detail ? `：${detail}` : ''}`);
      }
      const outputStat = await statFn(outputPath).catch(() => null);
      if (!outputStat?.size) throw new Error('FFmpeg 未生成输出文件。');
      if (outputStat.size > maxOutputBytes) throw new Error(`输出文件超过上限 ${maxOutputBytes} 字节。`);
      state.bytes = outputStat.size;
      state.probe = await probeOutput().catch(error => ({probeError: error instanceof Error ? error.message : String(error)}));
      if (canceled) return;
      state.phase = 'ready';
    } catch (error) {
      activeChild = null;
      if (!canceled) {
        state.phase = 'error';
        state.error = error instanceof Error ? error.message : String(error);
      }
    }
  };

  const handler = async (req, res) => {
    let origin = '';
    try {
      origin = String(req.headers.origin || '').trim().replace(/\/+$/, '');
      if (origin && !allowedOrigins.includes(origin)) {
        sendJson(res, 403, {error: '不允许的跨域来源。'});
        return;
      }
      const url = new URL(req.url || '/', 'http://sandbox.local');
      const method = req.method || 'GET';

      if (method === 'OPTIONS') {
        res.writeHead(204, {
          ...corsHeaders(origin),
          'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
          'Access-Control-Allow-Headers': 'Authorization, Content-Type',
          'Access-Control-Max-Age': '600',
          'Cache-Control': 'no-store',
        });
        res.end();
        return;
      }

      if (url.pathname === '/health' && method === 'GET') {
        sendJson(res, 200, {ok: true, ffmpeg: true, ffprobe: true}, origin);
        return;
      }

      if (url.pathname === '/file') {
        if (method !== 'GET') { sendJson(res, 405, {error: '不支持的请求方法。'}, origin); return; }
        if (!authorized(req, url, true)) { sendJson(res, 401, {error: '令牌无效。'}, origin); return; }
        if (state.phase !== 'ready') { sendJson(res, 409, {error: 'MOV 尚未生成。'}, origin); return; }
        const info = await statFn(outputPath).catch(() => null);
        if (!info?.size) { sendJson(res, 410, {error: '输出文件已被清理。'}, origin); return; }
        let start = 0;
        let end = info.size - 1;
        let status = 200;
        const range = String(req.headers.range || '');
        if (range) {
          const match = /^bytes=(\d*)-(\d*)$/.exec(range);
          if (!match) { res.writeHead(416, {'Content-Range': `bytes */${info.size}`, ...corsHeaders(origin)}); res.end(); return; }
          if (match[1] === '') {
            const suffix = Number(match[2]);
            if (!Number.isFinite(suffix) || suffix <= 0) { res.writeHead(416, {'Content-Range': `bytes */${info.size}`, ...corsHeaders(origin)}); res.end(); return; }
            start = Math.max(0, info.size - suffix);
          } else {
            start = Number(match[1]);
            if (match[2] !== '') end = Math.min(end, Number(match[2]));
          }
          if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= info.size) {
            res.writeHead(416, {'Content-Range': `bytes */${info.size}`, ...corsHeaders(origin)});
            res.end();
            return;
          }
          status = 206;
        }
        const name = sanitizeDownloadName(url.searchParams.get('name'));
        const headers = {
          'Content-Type': 'video/quicktime',
          'Content-Length': end - start + 1,
          'Accept-Ranges': 'bytes',
          'Content-Disposition': `attachment; filename="transparent.mov"; filename*=UTF-8''${encodeURIComponent(name)}`,
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
          ...corsHeaders(origin),
        };
        if (status === 206) headers['Content-Range'] = `bytes ${start}-${end}/${info.size}`;
        res.writeHead(status, headers);
        const stream = fs.createReadStream(outputPath, {start, end});
        stream.on('error', () => { res.destroy(); });
        res.once('finish', () => markFileRangeSent(status === 206 ? start : 0, status === 206 ? end : info.size - 1, info.size));
        stream.pipe(res);
        return;
      }

      if (!authorized(req, url)) { sendJson(res, 401, {error: '令牌无效。'}, origin); return; }

      const captureMatch = /^\/capture\/(\d+)$/.exec(url.pathname);
      if (captureMatch && method === 'PUT') {
        if (state.phase !== 'uploading') { sendJson(res, 409, {error: '已停止接收分片。'}, origin); return; }
        const index = Number(captureMatch[1]);
        if (!Number.isInteger(index) || index < 0 || index > parts.size) {
          sendJson(res, 409, {error: `分片顺序错误，期望 ${parts.size}。`}, origin);
          return;
        }
        const contentType = String(req.headers['content-type'] || '');
        if (contentType && !contentType.includes('application/octet-stream')) {
          sendJson(res, 415, {error: '只接受录制视频分片。'}, origin);
          return;
        }
        let body;
        try {
          body = await readBody(req);
        } catch (error) {
          sendJson(res, error.status || 400, {error: error.message || '分片读取失败。'}, origin);
          return;
        }
        if (!body.length) { sendJson(res, 400, {error: '分片内容为空。'}, origin); return; }
        const previousSize = parts.get(index) || 0;
        const nextTotal = totalBytes - previousSize + body.length;
        if (nextTotal > maxInputBytes) {
          sendJson(res, 413, {error: `录制数据超过上限 ${maxInputBytes} 字节。`}, origin);
          return;
        }
        await fs.promises.writeFile(partPath(index), body);
        parts.set(index, body.length);
        totalBytes = nextTotal;
        const last = url.searchParams.get('last') === '1';
        if (last) {
          if (index !== parts.size - 1) { sendJson(res, 400, {error: '最后分片必须是最新分片。'}, origin); return; }
          await mergeParts(parts.size);
          const merged = await statFn(inputPath);
          if (!merged?.size || merged.size !== totalBytes) {
            sendJson(res, 500, {error: '分片合并校验失败。'}, origin);
            return;
          }
          state.phase = 'uploaded';
          state.inputBytes = totalBytes;
        }
        sendJson(res, 200, {ok: true, index, received: totalBytes, last}, origin);
        return;
      }

      if (url.pathname === '/encode' && method === 'POST') {
        if (state.phase !== 'uploaded') {
          sendJson(res, 409, {error: state.phase === 'encoding' ? '转码已在进行。' : '录制分片尚未上传完成。'}, origin);
          return;
        }
        const fps = Number(url.searchParams.get('fps'));
        if (!SUPPORTED_FPS.includes(fps)) { sendJson(res, 400, {error: '无效的录制帧率。'}, origin); return; }
        state.phase = 'encoding';
        state.fps = fps;
        void runEncode(fps);
        sendJson(res, 202, {state: 'encoding'}, origin);
        return;
      }

      if (url.pathname === '/status' && method === 'GET') {
        sendJson(res, 200, {
          state: state.phase === 'uploaded' ? 'uploading' : state.phase,
          seconds: state.seconds,
          bytes: state.bytes,
          fileSent: state.fileSent,
          ...(state.error ? {error: state.error} : {}),
          ...(state.probe ? {probe: state.probe} : {}),
        }, origin);
        return;
      }

      if (url.pathname === '/cancel' && method === 'POST') {
        canceled = true;
        state.phase = 'canceled';
        if (activeChild) {
          try { activeChild.kill('SIGKILL'); } catch { /* already gone */ }
        }
        await cleanupFiles();
        sendJson(res, 200, {canceled: true}, origin);
        return;
      }

      sendJson(res, 404, {error: '不支持的请求。'}, origin);
    } catch (error) {
      sendJson(res, 500, {error: error instanceof Error ? error.message : '作业服务出错。'}, origin);
    }
  };

  return {
    handler,
    state,
    close: async () => {
      canceled = true;
      if (cleanupTimer) { clearTimeout(cleanupTimer); cleanupTimer = null; }
      if (activeChild) { try { activeChild.kill('SIGKILL'); } catch { /* ignore */ } }
      await cleanupFiles();
    },
  };
}

const isMain = (() => {
  try {
    return Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
})();

if (isMain) {
  const port = Number(process.env.MOV_PORT) || 8080;
  const job = createJobServer({exitOnCleanup: true});
  const server = http.createServer((req, res) => { void job.handler(req, res); });
  server.listen(port, '0.0.0.0', () => {
    console.log(`mov job server listening on ${port}`);
  });
  const shutdown = () => {
    server.close(() => {
      void job.close().finally(() => process.exit(0));
    });
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}
