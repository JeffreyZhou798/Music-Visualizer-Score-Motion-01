import {DEFAULT_LIMITS} from '../server/limits';
import type {TransparentExportLimits} from '../server/limits';

export type TransparentExportFormat = 'webm' | 'prores';

export type TransparentExportPlan = {
  enabled: boolean;
  region?: string;
  formats: {webm: true; prores: boolean};
  limits: TransparentExportLimits;
  reason?: string;
};

const UNAVAILABLE_REASON = '无法读取云端转码配置（本地离线预览或网络异常）';
const CLOUD_TIMEOUT_MS = 8_000;
const DEFAULT_CHUNK_BYTES = 8 * 1024 * 1024;
const MIN_CHUNK_BYTES = 1024 * 1024;
const DEFAULT_DOWNLOAD_POLL_MS = 2_000;
const DEFAULT_DOWNLOAD_TIMEOUT_MS = 44 * 60 * 1000; // sandbox TTL (45 min) is the real bound; keep a 1-minute safety margin

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPositiveNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function parseNumberRecord(value: unknown, requiredKeys: number[]): Record<string, number> | null {
  if (!isObject(value)) return null;
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!isPositiveNumber(record[key])) return null;
  }
  for (const key of requiredKeys) {
    if (!isPositiveNumber(record[String(key)])) return null;
  }
  const result: Record<string, number> = {};
  for (const key of Object.keys(record)) result[key] = record[key] as number;
  return result;
}

function parseLimits(value: unknown): TransparentExportLimits | null {
  if (!isObject(value)) return null;
  const fps = value.fps;
  if (!Array.isArray(fps) || !fps.length || !fps.every(item => typeof item === 'number' && Number.isInteger(item) && item > 0)) return null;
  if (!isPositiveNumber(value.maxWidth) || !isPositiveNumber(value.maxHeight) || !isPositiveNumber(value.maxInputBytes) || !isPositiveNumber(value.maxOutputBytes)) return null;
  const maxSecondsByFps = parseNumberRecord(value.maxSecondsByFps, [30, 60]);
  const estimatedBytesPerSecond = parseNumberRecord(value.estimatedBytesPerSecond, [30, 60]);
  if (!maxSecondsByFps || !estimatedBytesPerSecond) return null;
  return {
    fps: fps as number[],
    maxWidth: value.maxWidth,
    maxHeight: value.maxHeight,
    maxSecondsByFps,
    maxInputBytes: value.maxInputBytes,
    maxOutputBytes: value.maxOutputBytes,
    estimatedBytesPerSecond,
  };
}

export function unavailablePlan(reason: string = UNAVAILABLE_REASON): TransparentExportPlan {
  return {
    enabled: false,
    formats: {webm: true, prores: false},
    limits: {...DEFAULT_LIMITS, fps: [...DEFAULT_LIMITS.fps], maxSecondsByFps: {...DEFAULT_LIMITS.maxSecondsByFps}, estimatedBytesPerSecond: {...DEFAULT_LIMITS.estimatedBytesPerSecond}},
    reason,
  };
}

/** Parse and validate the JSON returned by /api/mov/config. Never throws. */
export function parseTransparentExportPlan(raw: unknown): TransparentExportPlan {
  if (!isObject(raw)) return unavailablePlan('云端转码配置格式无效');
  const formats = raw.formats;
  const limits = parseLimits(raw.limits);
  if (!isObject(formats) || formats.webm !== true || typeof formats.prores !== 'boolean' || !limits) {
    return unavailablePlan('云端转码配置格式无效');
  }
  const enabled = raw.enabled === true;
  const prores = enabled && formats.prores === true;
  const reason = typeof raw.reason === 'string' && raw.reason ? raw.reason : undefined;
  const plan: TransparentExportPlan = {
    enabled: enabled && prores,
    formats: {webm: true, prores},
    limits,
  };
  if (typeof raw.region === 'string' && raw.region) plan.region = raw.region;
  if (!prores) plan.reason = reason || '云端 ProRes 暂不可用';
  return plan;
}

export async function requestTransparentExportPlan(fetchImpl: typeof fetch = fetch): Promise<TransparentExportPlan> {
  try {
    const timeout = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(CLOUD_TIMEOUT_MS) : undefined;
    const response = await fetchImpl('/api/mov/config', {cache: 'no-store', signal: timeout});
    if (!response.ok) return unavailablePlan(`无法读取云端转码配置（HTTP ${response.status}）`);
    const contentType = response.headers?.get?.('content-type') || '';
    if (!contentType.toLowerCase().includes('application/json')) return unavailablePlan(UNAVAILABLE_REASON);
    let data: unknown;
    try { data = await response.json(); } catch { return unavailablePlan(UNAVAILABLE_REASON); }
    return parseTransparentExportPlan(data);
  } catch {
    return unavailablePlan(UNAVAILABLE_REASON);
  }
}

let cachedPlan: TransparentExportPlan | undefined;
let inflightPlan: Promise<TransparentExportPlan> | undefined;

export function loadTransparentExportPlan(): Promise<TransparentExportPlan> {
  if (cachedPlan) return Promise.resolve(cachedPlan);
  if (!inflightPlan) {
    inflightPlan = requestTransparentExportPlan()
      .then(plan => { cachedPlan = plan; return plan; })
      .finally(() => { inflightPlan = undefined; });
  }
  return inflightPlan;
}

export async function refreshTransparentExportPlan(): Promise<TransparentExportPlan> {
  cachedPlan = undefined;
  inflightPlan = undefined;
  return loadTransparentExportPlan();
}

export function resetTransparentExportPlanForTests() {
  cachedPlan = undefined;
  inflightPlan = undefined;
}

export class ChunkUploadError extends Error {
  status?: number;
  payloadTooLarge: boolean;
  constructor(message: string, options: {status?: number; payloadTooLarge?: boolean} = {}) {
    super(message);
    this.name = 'ChunkUploadError';
    this.status = options.status;
    this.payloadTooLarge = options.payloadTooLarge ?? false;
  }
}

function isLikelyNetworkFailure(error: unknown): boolean {
  if (error instanceof ChunkUploadError) return error.status === undefined || error.status === 0;
  return error instanceof TypeError;
}

function wait(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(signal.reason ?? new Error('已取消'));
  if (ms <= 0) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => { signal.removeEventListener('abort', onAbort); resolve(); }, ms);
    const onAbort = () => { clearTimeout(timer); reject(signal.reason ?? new Error('已取消')); };
    signal.addEventListener('abort', onAbort, {once: true});
  });
}

export type UploadCaptureOptions = {
  initialChunkBytes?: number;
  minChunkBytes?: number;
  maxRetries?: number;
  retryDelayMs?: number;
};

/**
 * Upload a Blob in sequential chunks. A rejected oversized chunk halves the
 * chunk size and retries the same index (the server overwrites that index).
 */
export async function uploadCapture(
  blob: Blob,
  putChunk: (index: number, chunk: Blob, last: boolean) => Promise<void>,
  onProgress: (fraction: number) => void,
  signal: AbortSignal,
  options: UploadCaptureOptions = {},
): Promise<{chunks: number; chunkBytes: number}> {
  let chunkBytes = options.initialChunkBytes ?? DEFAULT_CHUNK_BYTES;
  const minChunkBytes = options.minChunkBytes ?? MIN_CHUNK_BYTES;
  const maxRetries = options.maxRetries ?? 2;
  const retryDelayMs = options.retryDelayMs ?? 250;
  if (blob.size <= 0) throw new Error('录制数据为空，无法上传。');
  let offset = 0;
  let index = 0;
  let networkFailures = 0;

  outer: while (offset < blob.size) {
    if (signal.aborted) throw signal.reason ?? new Error('已取消');
    const end = Math.min(offset + chunkBytes, blob.size);
    const chunk = blob.slice(offset, end);
    const last = end >= blob.size;
    let attempt = 0;
    for (;;) {
      try {
        await putChunk(index, chunk, last);
        break;
      } catch (error) {
        if (signal.aborted) throw signal.reason ?? error;
        const tooLarge = error instanceof ChunkUploadError && error.payloadTooLarge;
        const networkFailure = isLikelyNetworkFailure(error);
        const canShrink = chunk.size > 1 && chunkBytes > minChunkBytes;
        if (canShrink && (tooLarge || (networkFailure && networkFailures >= 1))) {
          chunkBytes = Math.max(minChunkBytes, Math.floor(chunkBytes / 2));
          networkFailures = 0;
          attempt = 0;
          continue outer;
        }
        if (networkFailure) networkFailures += 1;
        attempt += 1;
        if (attempt > maxRetries) throw error;
        await wait(retryDelayMs * attempt, signal);
      }
    }
    offset = end;
    index += 1;
    networkFailures = 0;
    onProgress(offset / blob.size);
  }
  return {chunks: index, chunkBytes};
}

type ProResJob = {
  sandboxId: string;
  token: string;
  deleteToken: string;
  baseUrl: string;
};

export type ProResProbe = {
  codecName?: string;
  profile?: string;
  pixFmt?: string;
  alphaMin?: number;
  alphaMax?: number;
};

export type ProResConversionResult = {url: string; bytes: number; probe?: ProResProbe; waitForDownload: () => Promise<void>};

function isProResJob(value: unknown): value is ProResJob {
  if (!isObject(value)) return false;
  for (const key of ['sandboxId', 'token', 'deleteToken', 'baseUrl'] as const) {
    if (typeof value[key] !== 'string' || !value[key]) return false;
  }
  try {
    const baseUrl = value.baseUrl;
    if (typeof baseUrl !== 'string') return false;
    const url = new URL(baseUrl);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
  } catch { return false; }
  return true;
}

function authHeaders(token: string): Record<string, string> {
  return {Authorization: `Bearer ${token}`};
}

async function responseError(response: Response, fallback: string): Promise<string> {
  try {
    const contentType = response.headers?.get?.('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = await response.json() as {error?: unknown};
      if (typeof data.error === 'string' && data.error) return data.error;
    }
  } catch { /* ignore */ }
  return `${fallback}（HTTP ${response.status}）`;
}

async function stopJob(sandboxId: string, deleteToken: string, keepalive = false): Promise<void> {
  try {
    await fetch(`/api/mov/jobs/${encodeURIComponent(sandboxId)}`, {
      method: 'DELETE',
      headers: authHeaders(deleteToken),
      keepalive,
    });
  } catch { /* best-effort cleanup */ }
}

type ActiveJob = {sandboxId: string; deleteToken: string; downloading?: boolean};
const activeJobs = new Map<string, ActiveJob>();
let unloadInstalled = false;

/** Ask the server to stop active sandboxes when the page is closed. */
export function installProResUnloadCleanup(): () => void {
  if (unloadInstalled || typeof window === 'undefined') return () => {};
  unloadInstalled = true;
  const onPageHide = () => {
    for (const job of activeJobs.values()) {
      // A download may outlive the page in Chrome's download manager. Do not
      // stop the sandbox while the file is being delivered; the 45-minute TTL
      // cleans up after the download instead.
      if (job.downloading) continue;
      try {
        void fetch(`/api/mov/jobs/${encodeURIComponent(job.sandboxId)}/stop`, {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({deleteToken: job.deleteToken}),
          keepalive: true,
        });
      } catch { /* page is unloading */ }
    }
  };
  window.addEventListener('pagehide', onPageHide);
  return () => {
    window.removeEventListener('pagehide', onPageHide);
    unloadInstalled = false;
  };
}

export type ProResConversionOptions = {
  fps: number;
  width: number;
  height: number;
  seconds: number;
  pollIntervalMs?: number;
  downloadPollIntervalMs?: number;
  downloadTimeoutMs?: number;
  chunkBytes?: number;
};

export async function convertTransparentProRes(
  blob: Blob,
  options: ProResConversionOptions,
  filename: string,
  signal: AbortSignal,
  onProgress: (message: string) => void,
): Promise<ProResConversionResult> {
  const plan = await loadTransparentExportPlan();
  if (!plan.formats.prores) throw new Error(`云端 ProRes 暂不可用：${plan.reason || '未开启'}`);
  onProgress('正在准备云端转码环境（首次约 30–60 秒）…');
  const created = await fetch('/api/mov/jobs', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({fps: options.fps, width: options.width, height: options.height, seconds: options.seconds}),
    signal,
  });
  if (!created.ok) throw new Error(await responseError(created, '云端 ProRes 暂不可用'));
  let jobRaw: unknown;
  try { jobRaw = await created.json(); } catch { throw new Error('云端返回的作业信息无效。'); }
  if (!isProResJob(jobRaw)) throw new Error('云端返回的作业信息无效。');
  const job: ProResJob = jobRaw;
  const baseUrl = job.baseUrl.replace(/\/$/, '');
  activeJobs.set(job.sandboxId, {sandboxId: job.sandboxId, deleteToken: job.deleteToken, downloading: false});
  let ready = false;
  // The sandbox is stopped only after the job server reports that the whole
  // output file was delivered (fileSent), so a slow GB-scale download is
  // never cut off by a fixed cleanup timer.
  const waitForDownload = async (): Promise<void> => {
    const active = activeJobs.get(job.sandboxId);
    if (active) active.downloading = true;
    const deadline = Date.now() + (options.downloadTimeoutMs ?? DEFAULT_DOWNLOAD_TIMEOUT_MS);
    const interval = options.downloadPollIntervalMs ?? DEFAULT_DOWNLOAD_POLL_MS;
    try {
      while (Date.now() < deadline) {
        try {
          const response = await fetch(`${baseUrl}/status`, {headers: authHeaders(job.token), cache: 'no-store'});
          if (response.status === 404 || response.status === 410) return;
          if (response.ok) {
            const status = await response.json() as {fileSent?: boolean; state?: string};
            if (status.fileSent === true || status.state === 'canceled' || status.state === 'error') break;
          }
        } catch { /* transient polling failure; keep waiting */ }
        await new Promise<void>(resolve => setTimeout(resolve, interval));
      }
    } finally {
      activeJobs.delete(job.sandboxId);
      await stopJob(job.sandboxId, job.deleteToken, true);
    }
  };
  try {
    const uploadStarted = () => onProgress('正在上传录制（0%）…');
    uploadStarted();
    const putChunk = async (index: number, chunk: Blob, last: boolean) => {
      const response = await fetch(`${baseUrl}/capture/${index}?last=${last ? 1 : 0}`, {
        method: 'PUT',
        headers: {...authHeaders(job.token), 'Content-Type': 'application/octet-stream'},
        body: chunk,
        signal,
      });
      if (!response.ok) {
        throw new ChunkUploadError(await responseError(response, `分片 ${index} 上传失败`), {
          status: response.status,
          payloadTooLarge: response.status === 413 || response.status === 400,
        });
      }
    };
    await uploadCapture(blob, putChunk, fraction => {
      onProgress(`正在上传录制（${Math.floor(fraction * 100)}%）…`);
    }, signal, {initialChunkBytes: options.chunkBytes ?? DEFAULT_CHUNK_BYTES});

    onProgress('正在生成 ProRes 透明 MOV · 已处理 0 秒…');
    const encode = await fetch(`${baseUrl}/encode?fps=${encodeURIComponent(String(options.fps))}`, {
      method: 'POST',
      headers: authHeaders(job.token),
      signal,
    });
    if (!encode.ok) throw new Error(await responseError(encode, '无法启动云端转码'));

    const pollIntervalMs = options.pollIntervalMs ?? 1000;
    for (;;) {
      if (signal.aborted) throw signal.reason ?? new Error('已取消');
      const response = await fetch(`${baseUrl}/status`, {headers: authHeaders(job.token), cache: 'no-store', signal});
      if (!response.ok) throw new Error(await responseError(response, '读取云端转码状态失败'));
      const status = await response.json() as {state?: string; seconds?: number; bytes?: number; error?: string; probe?: ProResProbe};
      if (status.state === 'error') throw new Error(status.error || '透明 MOV 转码失败。');
      if (status.state === 'ready') {
        const bytes = Number(status.bytes) || 0;
        ready = true;
        const url = `${baseUrl}/file?token=${encodeURIComponent(job.token)}&name=${encodeURIComponent(filename)}`;
        onProgress(`正在下载 MOV（约 ${(bytes / 1024 / 1024).toFixed(1)} MB）…`);
        return {url, bytes, ...(status.probe ? {probe: status.probe} : {}), waitForDownload};
      }
      onProgress(`正在生成 ProRes 透明 MOV · 已处理 ${Math.floor(Number(status.seconds) || 0)} 秒…`);
      await wait(pollIntervalMs, signal);
    }
  } finally {
    if (!ready) {
      activeJobs.delete(job.sandboxId);
      await Promise.allSettled([
        fetch(`${baseUrl}/cancel`, {method: 'POST', headers: authHeaders(job.token)}).catch(() => undefined),
        stopJob(job.sandboxId, job.deleteToken, true),
      ]);
    }
  }
}
