import {describe, expect, it} from 'vitest';
import {DEFAULT_LIMITS, estimateOutputBytes, limitsFromEnv, validateRecordingRequest} from './limits';

describe('limitsFromEnv', () => {
  it('uses the documented defaults', () => {
    const limits = limitsFromEnv({});
    expect(limits).toEqual(DEFAULT_LIMITS);
    expect(limits.fps).toEqual([30, 60]);
    expect(limits.maxSecondsByFps).toEqual({30: 300, 60: 180});
    expect(limits.estimatedBytesPerSecond).toEqual({30: 20_700_000, 60: 41_400_000});
  });

  it('accepts environment overrides and ignores invalid values', () => {
    const limits = limitsFromEnv({
      MOV_MAX_SECONDS_30: '120', MOV_MAX_SECONDS_60: 'abc',
      MOV_MAX_INPUT_BYTES: '1000', MOV_MAX_OUTPUT_BYTES: '-5',
    });
    expect(limits.maxSecondsByFps).toEqual({30: 120, 60: 180});
    expect(limits.maxInputBytes).toBe(1000);
    expect(limits.maxOutputBytes).toBe(DEFAULT_LIMITS.maxOutputBytes);
  });
});

describe('validateRecordingRequest', () => {
  it('accepts 1080p 30fps at the 300 second boundary', () => {
    expect(validateRecordingRequest({fps: 30, width: 1920, height: 1080, seconds: 300}, DEFAULT_LIMITS)).toBeNull();
  });

  it('rejects 4K, 120 fps, over-duration and invalid values', () => {
    expect(validateRecordingRequest({fps: 30, width: 3840, height: 2160, seconds: 30}, DEFAULT_LIMITS)).toContain('1080p');
    expect(validateRecordingRequest({fps: 120, width: 1920, height: 1080, seconds: 30}, DEFAULT_LIMITS)).toContain('30 / 60 fps');
    expect(validateRecordingRequest({fps: 30, width: 1920, height: 1080, seconds: 301}, DEFAULT_LIMITS)).toContain('300 秒');
    expect(validateRecordingRequest({fps: 60, width: 1920, height: 1080, seconds: 181}, DEFAULT_LIMITS)).toContain('180 秒');
    expect(validateRecordingRequest({fps: 30, width: 0, height: 1080, seconds: 1}, DEFAULT_LIMITS)).toContain('尺寸无效');
    expect(validateRecordingRequest({fps: 30, width: 1920, height: 1080, seconds: 0}, DEFAULT_LIMITS)).toContain('时长无效');
  });

  it('enforces the output byte limit from estimated bitrate', () => {
    const limits = {...DEFAULT_LIMITS, maxSecondsByFps: {30: 10000, 60: 10000}, maxOutputBytes: 1_000_000};
    expect(validateRecordingRequest({fps: 30, width: 1920, height: 1080, seconds: 10}, limits)).toContain('超过云端上限');
    expect(estimateOutputBytes(30, 10, limits)).toBe(207_000_000);
    expect(estimateOutputBytes(60, 10, limits)).toBe(414_000_000);
  });
});
