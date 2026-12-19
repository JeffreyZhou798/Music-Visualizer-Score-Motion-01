export type TransparentExportLimits = {
  fps: number[];
  maxWidth: number;
  maxHeight: number;
  maxSecondsByFps: Record<string, number>;
  maxInputBytes: number;
  maxOutputBytes: number;
  estimatedBytesPerSecond: Record<string, number>;
};

export const DEFAULT_LIMITS: TransparentExportLimits = {
  fps: [30, 60],
  maxWidth: 1920,
  maxHeight: 1080,
  maxSecondsByFps: {30: 300, 60: 180},
  maxInputBytes: 600 * 1024 * 1024,
  maxOutputBytes: 8 * 1024 ** 3,
  estimatedBytesPerSecond: {30: 20_700_000, 60: 41_400_000},
};

export type TransparentRecordingRequest = {
  fps: number;
  width: number;
  height: number;
  seconds: number;
};

function positiveNumber(value: string | undefined, fallback: number): number {
  if (value === undefined || value === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

export function limitsFromEnv(env: Record<string, string | undefined>): TransparentExportLimits {
  return {
    fps: [...DEFAULT_LIMITS.fps],
    maxWidth: DEFAULT_LIMITS.maxWidth,
    maxHeight: DEFAULT_LIMITS.maxHeight,
    maxSecondsByFps: {
      30: positiveNumber(env.MOV_MAX_SECONDS_30, DEFAULT_LIMITS.maxSecondsByFps[30]),
      60: positiveNumber(env.MOV_MAX_SECONDS_60, DEFAULT_LIMITS.maxSecondsByFps[60]),
    },
    maxInputBytes: positiveNumber(env.MOV_MAX_INPUT_BYTES, DEFAULT_LIMITS.maxInputBytes),
    maxOutputBytes: positiveNumber(env.MOV_MAX_OUTPUT_BYTES, DEFAULT_LIMITS.maxOutputBytes),
    estimatedBytesPerSecond: {...DEFAULT_LIMITS.estimatedBytesPerSecond},
  };
}

export function estimateOutputBytes(fps: number, seconds: number, limits: TransparentExportLimits): number {
  const rate = limits.estimatedBytesPerSecond[String(fps)] ?? 0;
  return Math.max(0, rate * Math.max(0, seconds));
}

/** Returns a user-readable reason when the request is not allowed, otherwise null. */
export function validateRecordingRequest(input: TransparentRecordingRequest, limits: TransparentExportLimits): string | null {
  const {fps, width, height, seconds} = input;
  if (!Number.isFinite(fps) || !Number.isInteger(fps) || !limits.fps.includes(fps)) {
    return `云端 ProRes 仅支持 ${limits.fps.join(' / ')} fps，请调整帧率或改用透明 WebM。`;
  }
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return '录制画面尺寸无效。';
  }
  if (width > limits.maxWidth || height > limits.maxHeight) {
    return `云端 ProRes 仅支持 ${limits.maxHeight}p 及以下，请将清晰度改为 1080p，或改用透明 WebM；4K ProRes 请使用本地版。`;
  }
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return '录制时长无效。';
  }
  const maxSeconds = limits.maxSecondsByFps[String(fps)] ?? 0;
  if (maxSeconds > 0 && seconds > maxSeconds) {
    return `云端 ProRes 在 ${fps} fps 下最长支持 ${maxSeconds} 秒，本曲约 ${Math.ceil(seconds)} 秒；请改用透明 WebM 或截取片段。`;
  }
  const estimated = estimateOutputBytes(fps, seconds, limits);
  if (estimated > limits.maxOutputBytes) {
    const gb = (value: number) => (value / 1024 ** 3).toFixed(2);
    return `预计输出约 ${gb(estimated)} GB，超过云端上限 ${gb(limits.maxOutputBytes)} GB；请缩短片段或改用透明 WebM。`;
  }
  return null;
}
