import {randomBytes, randomUUID} from 'node:crypto';
import type {IncomingMessage, ServerResponse} from 'node:http';
import {getCloudConfig} from './cloudConfig';
import {originAllowed, readJsonBody, sendJson, signDeleteToken} from './http';
import {validateRecordingRequest, type TransparentRecordingRequest} from './limits';
import {defaultSandboxOps, type JobSandbox, type SandboxOps} from './sandboxClient';
import {SANDBOX_SERVER_SOURCE} from './sandboxSource';

const SANDBOX_PORT = 8080;
const SANDBOX_TIMEOUT_MS = 2_700_000; // Hobby maximum: 45 minutes
// Keep the worst-case setup budget (60 + 120 + 20 + 60 = 260 s) below the
// 300-second function maxDuration so failures are caught and the sandbox is stopped.
const APT_UPDATE_TIMEOUT_MS = 60_000;
const APT_INSTALL_TIMEOUT_MS = 120_000;
const SELF_CHECK_TIMEOUT_MS = 20_000;
const HEALTH_TIMEOUT_MS = 60_000;
const DELETE_TOKEN_TTL_SECONDS = 7_200;
const JOB_NAME_PREFIX = 'mov-';

export type JobsDeps = {
  env?: Record<string, string | undefined>;
  sandbox?: SandboxOps;
  script?: string;
  waitHealth?: (baseUrl: string) => Promise<boolean>;
  now?: () => number;
};

const defaultWaitHealth = async (baseUrl: string): Promise<boolean> => {
  const deadline = Date.now() + HEALTH_TIMEOUT_MS;
  while (Date.now() < deadline) {
    try {
      const signal = typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(3000) : undefined;
      const response = await fetch(`${baseUrl.replace(/\/$/, '')}/health`, {cache: 'no-store', signal});
      if (response.ok) {
        const body = await response.json() as {ok?: boolean};
        if (body?.ok === true) return true;
      }
    } catch { /* service may still be starting */ }
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  return false;
};

function parseRecordingRequest(value: unknown): TransparentRecordingRequest | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const body = value as Record<string, unknown>;
  const {fps, width, height, seconds} = body;
  if (typeof fps !== 'number' || typeof width !== 'number' || typeof height !== 'number' || typeof seconds !== 'number') return null;
  return {fps, width, height, seconds};
}

function alertError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createJobsHandler(deps: JobsDeps = {}) {
  const now = deps.now ?? (() => Date.now());
  const sandboxOps = deps.sandbox ?? defaultSandboxOps;
  const waitHealth = deps.waitHealth ?? defaultWaitHealth;

  return async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') { sendJson(res, 405, {error: '只支持 POST 请求。'}); return; }
    const config = getCloudConfig(deps.env ?? process.env);
    if (!config.enabled) { sendJson(res, 503, {error: config.reason || '云端 ProRes 未开启。'}); return; }
    // Cross-site browser requests always carry Origin; same-origin requests may
    // omit it in rare proxies/browsers, so reject only an explicitly foreign Origin.
    const originHeader = String(req.headers.origin || '').trim();
    if (originHeader && !originAllowed(req, config.origins)) {
      sendJson(res, 403, {error: '不允许的站点来源。'});
      return;
    }
    let raw: unknown;
    try {
      raw = await readJsonBody(req);
    } catch (error) {
      sendJson(res, 400, {error: alertError(error)});
      return;
    }
    const input = parseRecordingRequest(raw);
    if (!input) { sendJson(res, 400, {error: '请求参数无效。'}); return; }
    const validation = validateRecordingRequest(input, config.limits);
    if (validation) { sendJson(res, 400, {error: validation}); return; }

    try {
      const active = await sandboxOps.countActive(JOB_NAME_PREFIX);
      if (active >= config.maxConcurrent) {
        sendJson(res, 429, {error: '当前云端转码任务较多，请稍后再试或改用透明 WebM。'});
        return;
      }
    } catch (error) {
      console.warn('[mov/jobs] 无法统计当前作业数，按上限继续：', alertError(error));
    }

    let sandbox: JobSandbox | null = null;
    try {
      const token = randomBytes(32).toString('base64url');
      const name = `${JOB_NAME_PREFIX}${randomUUID()}`;
      sandbox = await sandboxOps.create({
        name,
        ports: [SANDBOX_PORT],
        timeout: SANDBOX_TIMEOUT_MS,
        persistent: false,
        env: {
          MOV_JOB_TOKEN: token,
          MOV_WORK_DIR: 'mov-job',
          PUBLIC_SITE_ORIGIN: config.origins.join(','),
          MOV_MAX_INPUT_BYTES: String(config.limits.maxInputBytes),
          MOV_MAX_OUTPUT_BYTES: String(config.limits.maxOutputBytes),
          MOV_MAX_SECONDS_30: String(config.limits.maxSecondsByFps[30]),
          MOV_MAX_SECONDS_60: String(config.limits.maxSecondsByFps[60]),
          DEBIAN_FRONTEND: 'noninteractive',
        },
        tags: {app: 'score-motion-mov'},
      });

      const update = await sandbox.runCommand({cmd: 'apt-get', args: ['update'], sudo: true, timeoutMs: APT_UPDATE_TIMEOUT_MS});
      if (update.exitCode !== 0) {
        const detail = (await update.stderr()).trim().split('\n').slice(-1)[0];
        throw new Error(`云端转码环境准备失败：apt-get update 失败${detail ? `（${detail}）` : ''}`);
      }
      const install = await sandbox.runCommand({cmd: 'apt-get', args: ['install', '-y', 'ffmpeg'], sudo: true, timeoutMs: APT_INSTALL_TIMEOUT_MS});
      if (install.exitCode !== 0) {
        const detail = (await install.stderr()).trim().split('\n').slice(-1)[0];
        throw new Error(`云端转码环境准备失败：ffmpeg 安装失败${detail ? `（${detail}）` : ''}`);
      }
      const selfCheck = await sandbox.runCommand({
        cmd: 'sh',
        args: ['-c', 'command -v ffmpeg >/dev/null 2>&1 && command -v ffprobe >/dev/null 2>&1 && ffmpeg -hide_banner -encoders 2>/dev/null | grep -q prores_ks && ffmpeg -hide_banner -decoders 2>/dev/null | grep -q libvpx-vp9'],
        timeoutMs: SELF_CHECK_TIMEOUT_MS,
      });
      if (selfCheck.exitCode !== 0) {
        throw new Error('云端转码环境不完整：缺少 ffmpeg/ffprobe、prores_ks 编码器或 libvpx-vp9 解码器。');
      }

      const script = deps.script ?? SANDBOX_SERVER_SOURCE;
      await sandbox.writeFiles([{path: 'server.mjs', content: script}]);
      await sandbox.runCommand({cmd: 'node', args: ['server.mjs'], detached: true, timeoutMs: SANDBOX_TIMEOUT_MS});

      const baseUrl = sandbox.domain(SANDBOX_PORT);
      const healthy = await waitHealth(baseUrl);
      if (!healthy) throw new Error('云端转码环境启动超时（60 秒）。');

      const deleteToken = signDeleteToken(config.secret, sandbox.name, Math.floor(now() / 1000) + DELETE_TOKEN_TTL_SECONDS);
      sendJson(res, 201, {
        sandboxId: sandbox.name,
        token,
        deleteToken,
        baseUrl,
        limits: config.limits,
      });
    } catch (error) {
      if (sandbox) {
        try { await sandbox.stop(); } catch { /* cleanup failure must not hide the error */ }
      }
      console.error('[mov/jobs] 创建作业失败：', alertError(error));
      sendJson(res, 503, {error: `云端 ProRes 暂不可用：${alertError(error)}`});
    }
  };
}
