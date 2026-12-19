import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {createJobServer} from './server.mjs';

const TOKEN = 'test-token-1234567890';
const ORIGIN = 'https://site.example';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function fakeSpawnFactory(config = {}) {
  const {
    probeCsv = '0.0,0.033\n4.967,0.033\n',
    outputBytes = Buffer.from('fake-mov'),
    ffmpegDelayMs = 5,
    alphaText = 'lavfi.signalstats.YMIN=0\nlavfi.signalstats.YMAX=255\n',
    failInstall = false,
  } = config;
  const calls = [];
  const encodeChildren = [];
  const spawnFn = (cmd, args) => {
    calls.push({cmd, args: [...args]});
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.stdout.on('data', () => {});
    child.stderr.on('data', () => {});
    let killed = false;
    child.killedByTest = () => killed;
    child.kill = signal => {
      if (killed) return;
      killed = true;
      setImmediate(() => child.emit('close', null, signal || 'SIGKILL'));
    };
    if (cmd === 'ffprobe' && args.includes('packet=pts_time,duration_time')) {
      setImmediate(() => {
        if (failInstall) { child.emit('close', 1, null); return; }
        child.stdout.write(probeCsv);
        child.emit('close', 0, null);
      });
    } else if (cmd === 'ffprobe' && args.includes('stream=codec_name,profile,pix_fmt')) {
      setImmediate(() => {
        child.stdout.write('codec_name=prores\nprofile=Profile 4\npix_fmt=yuva444p10le\n');
        child.emit('close', 0, null);
      });
    } else if (cmd === 'ffmpeg' && args.includes('alphaextract,signalstats,metadata=print:file=-')) {
      setImmediate(() => {
        child.stdout.write(alphaText);
        child.emit('close', 0, null);
      });
    } else if (cmd === 'ffmpeg') {
      encodeChildren.push(child);
      const outputPath = args[args.length - 1];
      setImmediate(async () => {
        try { await fs.writeFile(outputPath, outputBytes); } catch { /* ignore */ }
        child.stdout.write('out_time_us=1500000\n');
        setTimeout(() => {
          if (killed) return;
          child.stdout.write('out_time_us=5000000\n');
          child.emit('close', 0, null);
        }, ffmpegDelayMs).unref?.();
      });
    } else {
      setImmediate(() => child.emit('close', 0, null));
    }
    return child;
  };
  return {spawnFn, calls, encodeChildren};
}

async function startServer(options = {}) {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mov-server-'));
  const job = createJobServer({
    token: TOKEN,
    allowedOrigins: [ORIGIN],
    workDir,
    maxInputBytes: 1024,
    maxOutputBytes: 1024 * 1024,
    maxSecondsByFps: {30: 300, 60: 180},
    outputMonitorIntervalMs: 5,
    cleanupDelayMs: 60_000,
    ...options,
  });
  const server = http.createServer((req, res) => { void job.handler(req, res); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const base = `http://127.0.0.1:${address.port}`;
  return {
    base, job,
    close: async () => {
      await new Promise(resolve => server.close(resolve));
      await job.close();
    },
  };
}

function authHeaders(extra = {}) {
  return {authorization: `Bearer ${TOKEN}`, origin: ORIGIN, ...extra};
}

async function putChunk(base, index, body, last, headers = authHeaders({'content-type': 'application/octet-stream'})) {
  return fetch(`${base}/capture/${index}?last=${last ? 1 : 0}`, {method: 'PUT', headers, body});
}

async function uploadChunks(base, parts) {
  for (let index = 0; index < parts.length; index += 1) {
    const response = await putChunk(base, index, parts[index], index === parts.length - 1);
    assert.equal(response.status, 200, `chunk ${index} upload`);
  }
}

async function waitForPhase(base, wanted, timeoutMs = 1000) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    const response = await fetch(`${base}/status`, {headers: authHeaders()});
    last = await response.json();
    if (last.state === wanted) return last;
    await sleep(10);
  }
  return last;
}

test('health and CORS rules', async () => {
  const ctx = await startServer();
  try {
    const allowed = await fetch(`${ctx.base}/health`, {headers: {origin: ORIGIN}});
    assert.equal(allowed.status, 200);
    assert.equal(allowed.headers.get('access-control-allow-origin'), ORIGIN);
    assert.equal(allowed.headers.get('vary'), 'Origin');
    assert.deepEqual(await allowed.json(), {ok: true, ffmpeg: true, ffprobe: true});

    const forbidden = await fetch(`${ctx.base}/health`, {headers: {origin: 'https://evil.example'}});
    assert.equal(forbidden.status, 403);

    const preflight = await fetch(`${ctx.base}/capture/0`, {
      method: 'OPTIONS',
      headers: {origin: ORIGIN, 'access-control-request-method': 'PUT', 'access-control-request-headers': 'authorization,content-type'},
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), ORIGIN);
    assert.match(preflight.headers.get('access-control-allow-headers'), /Authorization/);

    const noToken = await fetch(`${ctx.base}/status`, {headers: {origin: ORIGIN}});
    assert.equal(noToken.status, 401);
    const badToken = await fetch(`${ctx.base}/status`, {headers: {origin: ORIGIN, authorization: 'Bearer wrong-token'}});
    assert.equal(badToken.status, 401);
    const good = await fetch(`${ctx.base}/status`, {headers: authHeaders()});
    assert.equal(good.status, 200);
    assert.equal(good.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await good.json(), {state: 'uploading', seconds: 0, bytes: 0, fileSent: false});
  } finally {
    await ctx.close();
  }
});

test('uploads chunks, merges, encodes ProRes, exposes probe info and supports Range downloads', async () => {
  const fake = fakeSpawnFactory();
  const ctx = await startServer({spawnFn: fake.spawnFn});
  try {
    const beforeEncode = await fetch(`${ctx.base}/encode?fps=30`, {method: 'POST', headers: authHeaders()});
    assert.equal(beforeEncode.status, 409);

    const first = await putChunk(ctx.base, 0, 'abc', false);
    assert.equal(first.status, 200);
    assert.deepEqual(await first.json(), {ok: true, index: 0, received: 3, last: false});
    const second = await putChunk(ctx.base, 1, 'defgh', true);
    assert.equal(second.status, 200);
    assert.deepEqual(await second.json(), {ok: true, index: 1, received: 8, last: true});

    const encode = await fetch(`${ctx.base}/encode?fps=30`, {method: 'POST', headers: authHeaders()});
    assert.equal(encode.status, 202);
    assert.deepEqual(await encode.json(), {state: 'encoding'});

    const ready = await waitForPhase(ctx.base, 'ready');
    assert.equal(ready.state, 'ready');
    assert.equal(ready.bytes, 8);
    assert.deepEqual(ready.probe, {
      codecName: 'prores', profile: 'Profile 4', pixFmt: 'yuva444p10le', alphaMin: 0, alphaMax: 255,
    });
    const encodeCall = fake.calls.find(call => call.cmd === 'ffmpeg' && call.args.includes('prores_ks'));
    assert.ok(encodeCall);
    assert.ok(encodeCall.args.some(arg => arg.includes('format=yuva444p10le,tpad=stop_mode=clone:stop=-1')));
    const durationIndex = encodeCall.args.indexOf('-t');
    assert.ok(Math.abs(Number(encodeCall.args[durationIndex + 1]) - 5) < 0.01);
    assert.equal(encodeCall.args.at(-1).endsWith('out.mov'), true);

    const file = await fetch(`${ctx.base}/file?token=${TOKEN}&name=${encodeURIComponent('透明乐谱.mov')}`);
    assert.equal(file.status, 200);
    assert.equal(file.headers.get('content-type'), 'video/quicktime');
    assert.match(file.headers.get('content-disposition'), /attachment;/);
    assert.match(file.headers.get('content-disposition'), /filename\*=UTF-8''/);
    assert.equal(file.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(await file.text(), 'fake-mov');

    const range = await fetch(`${ctx.base}/file?token=${TOKEN}&name=x.mov`, {headers: {range: 'bytes=1-3'}});
    assert.equal(range.status, 206);
    assert.equal(range.headers.get('content-range'), 'bytes 1-3/8');
    assert.equal(await range.text(), 'ake');

    const unauthorizedFile = await fetch(`${ctx.base}/file?token=wrong&name=x.mov`);
    assert.equal(unauthorizedFile.status, 401);

    await sleep(15);
    const afterFullFile = await (await fetch(`${ctx.base}/status`, {headers: authHeaders()})).json();
    assert.equal(afterFullFile.fileSent, true);
  } finally {
    await ctx.close();
  }
});

test('marks fileSent only after all Range bytes are delivered and never cuts off a paused Range download', async () => {
  const fake = fakeSpawnFactory({outputBytes: Buffer.from('abcdefgh')});
  const ctx = await startServer({spawnFn: fake.spawnFn, cleanupDelayMs: 25});
  try {
    await uploadChunks(ctx.base, ['abc']);
    await fetch(`${ctx.base}/encode?fps=30`, {method: 'POST', headers: authHeaders()});
    const ready = await waitForPhase(ctx.base, 'ready');
    assert.equal(ready.state, 'ready');

    const first = await fetch(`${ctx.base}/file?token=${TOKEN}&name=x.mov`, {headers: {range: 'bytes=0-3'}});
    assert.equal(first.status, 206);
    assert.equal(await first.text(), 'abcd');
    await sleep(60);
    // A premature cleanup would delete out.mov after 25 ms and make this fail.
    const midStatus = await (await fetch(`${ctx.base}/status`, {headers: authHeaders()})).json();
    assert.equal(midStatus.fileSent, false);
    const second = await fetch(`${ctx.base}/file?token=${TOKEN}&name=x.mov`, {headers: {range: 'bytes=4-7'}});
    assert.equal(second.status, 206);
    assert.equal(await second.text(), 'efgh');
    await sleep(15);
    const finalStatus = await (await fetch(`${ctx.base}/status`, {headers: authHeaders()})).json();
    assert.equal(finalStatus.fileSent, true);
  } finally {
    await ctx.close();
  }
});

test('allows idempotent chunk overwrite and rejects out-of-order chunks and bad input types', async () => {
  const fake = fakeSpawnFactory();
  const ctx = await startServer({spawnFn: fake.spawnFn});
  try {
    assert.equal((await putChunk(ctx.base, 0, 'old', false)).status, 200);
    assert.equal((await putChunk(ctx.base, 0, 'NEW', false)).status, 200);
    const outOfOrder = await putChunk(ctx.base, 3, 'x', false);
    assert.equal(outOfOrder.status, 409);
    const wrongType = await putChunk(ctx.base, 0, 'x', false, authHeaders({'content-type': 'text/plain'}));
    assert.equal(wrongType.status, 415);
    const empty = await putChunk(ctx.base, 0, '', false);
    assert.equal(empty.status, 400);
    const overwritten = await putChunk(ctx.base, 0, 'NEW', true);
    assert.equal(overwritten.status, 200);
    assert.deepEqual(await overwritten.json(), {ok: true, index: 0, received: 3, last: true});
    const status = await (await fetch(`${ctx.base}/status`, {headers: authHeaders()})).json();
    assert.equal(status.state, 'uploading');
    const afterUpload = await putChunk(ctx.base, 1, 'more', false);
    assert.equal(afterUpload.status, 409);
  } finally {
    await ctx.close();
  }
});

test('enforces the upload byte limit', async () => {
  const fake = fakeSpawnFactory();
  const ctx = await startServer({spawnFn: fake.spawnFn, maxInputBytes: 4});
  try {
    const tooLarge = await putChunk(ctx.base, 0, '12345', false);
    assert.equal(tooLarge.status, 413);
    const ok = await putChunk(ctx.base, 0, '1234', true);
    assert.equal(ok.status, 200);
  } finally {
    await ctx.close();
  }
});

test('rejects duplicate encode requests and probes the merged webm timeline', async () => {
  const fake = fakeSpawnFactory({probeCsv: '0.0,0.033\n9.967,0.033\n', ffmpegDelayMs: 50});
  const ctx = await startServer({spawnFn: fake.spawnFn});
  try {
    await uploadChunks(ctx.base, ['abc']);
    const first = await fetch(`${ctx.base}/encode?fps=30`, {method: 'POST', headers: authHeaders()});
    assert.equal(first.status, 202);
    const duplicate = await fetch(`${ctx.base}/encode?fps=30`, {method: 'POST', headers: authHeaders()});
    assert.equal(duplicate.status, 409);
    const ready = await waitForPhase(ctx.base, 'ready');
    assert.equal(ready.state, 'ready');
    const encodeCall = fake.calls.find(call => call.cmd === 'ffmpeg' && call.args.includes('prores_ks'));
    const durationIndex = encodeCall.args.indexOf('-t');
    assert.ok(Math.abs(Number(encodeCall.args[durationIndex + 1]) - 10) < 0.01);
  } finally {
    await ctx.close();
  }
});

test('rejects encode for invalid fps or durations above the per-fps limit', async () => {
  const fake = fakeSpawnFactory({probeCsv: '0,0\n500,0\n'});
  const ctx = await startServer({spawnFn: fake.spawnFn});
  try {
    await uploadChunks(ctx.base, ['abc']);
    const badFps = await fetch(`${ctx.base}/encode?fps=120`, {method: 'POST', headers: authHeaders()});
    assert.equal(badFps.status, 400);
    const encode = await fetch(`${ctx.base}/encode?fps=30`, {method: 'POST', headers: authHeaders()});
    assert.equal(encode.status, 202);
    const failed = await waitForPhase(ctx.base, 'error');
    assert.equal(failed.state, 'error');
    assert.match(failed.error, /超过 30 fps 上限 300 秒/);
    const file = await fetch(`${ctx.base}/file?token=${TOKEN}`);
    assert.equal(file.status, 409);
  } finally {
    await ctx.close();
  }
});

test('stops ffmpeg and reports an error when output exceeds the limit', async () => {
  const fake = fakeSpawnFactory({outputBytes: Buffer.from('0123456789'), ffmpegDelayMs: 1000});
  const ctx = await startServer({spawnFn: fake.spawnFn, maxOutputBytes: 5, outputMonitorIntervalMs: 5});
  try {
    await uploadChunks(ctx.base, ['abc']);
    const encode = await fetch(`${ctx.base}/encode?fps=30`, {method: 'POST', headers: authHeaders()});
    assert.equal(encode.status, 202);
    const failed = await waitForPhase(ctx.base, 'error');
    assert.equal(failed.state, 'error');
    assert.match(failed.error, /输出文件超过上限/);
    assert.equal(fake.encodeChildren[0].killedByTest(), true);
  } finally {
    await ctx.close();
  }
});

test('cancel kills ffmpeg, cleans files and prevents ready status', async () => {
  const fake = fakeSpawnFactory({ffmpegDelayMs: 1000});
  const ctx = await startServer({spawnFn: fake.spawnFn});
  try {
    await uploadChunks(ctx.base, ['abc']);
    await fetch(`${ctx.base}/encode?fps=30`, {method: 'POST', headers: authHeaders()});
    await sleep(20);
    const canceled = await fetch(`${ctx.base}/cancel`, {method: 'POST', headers: authHeaders()});
    assert.equal(canceled.status, 200);
    assert.deepEqual(await canceled.json(), {canceled: true});
    assert.equal(fake.encodeChildren[0].killedByTest(), true);
    const status = await (await fetch(`${ctx.base}/status`, {headers: authHeaders()})).json();
    assert.equal(status.state, 'canceled');
    const file = await fetch(`${ctx.base}/file?token=${TOKEN}`);
    assert.equal(file.status, 409);
  } finally {
    await ctx.close();
  }
});

test('rejects unexpected routes with 404 JSON', async () => {
  const ctx = await startServer();
  try {
    const response = await fetch(`${ctx.base}/nope`, {headers: authHeaders()});
    assert.equal(response.status, 404);
    assert.match((await response.json()).error, /不支持的请求/);
  } finally {
    await ctx.close();
  }
});
