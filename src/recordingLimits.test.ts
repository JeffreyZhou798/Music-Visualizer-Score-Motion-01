import {describe, expect, it} from 'vitest';
import {DEFAULT_LIMITS} from '../server/limits';
import {parseTransparentExportPlan} from './transparentExport';
import {estimatedProResSize, outputSizeForSettings, validateTransparentRecording} from './recordingLimits';

const enabledPlan = parseTransparentExportPlan({
  enabled: true,
  formats: {webm: true, prores: true},
  limits: DEFAULT_LIMITS,
});

const disabledPlan = parseTransparentExportPlan({
  enabled: false,
  formats: {webm: true, prores: false},
  limits: DEFAULT_LIMITS,
  reason: '云端 ProRes 未开启',
});

describe('transparent recording preflight', () => {
  it('always allows transparent WebM', () => {
    expect(validateTransparentRecording({plan: disabledPlan, format: 'webm', fps: 120, width: 3840, height: 2160, seconds: 9999})).toEqual({ok: true});
  });

  it('blocks ProRes when the cloud plan is unavailable and exposes the reason', () => {
    const result = validateTransparentRecording({plan: disabledPlan, format: 'prores', fps: 30, width: 1920, height: 1080, seconds: 10});
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain('云端 ProRes 未开启');
      expect(result.message).toContain('透明 WebM');
      expect(result.canAdjustTo1080p30).toBe(false);
    }
  });

  it('blocks the default 4K canvas and offers the 1080p/30 adjustment', () => {
    const result = validateTransparentRecording({plan: enabledPlan, format: 'prores', fps: 60, width: 3840, height: 2160, seconds: 30});
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain('1080p');
      expect(result.message).toContain('4K ProRes 请使用本地版');
      expect(result.canAdjustTo1080p30).toBe(true);
    }
  });

  it('blocks unsupported frame rates such as 120 fps', () => {
    const result = validateTransparentRecording({plan: enabledPlan, format: 'prores', fps: 120, width: 1920, height: 1080, seconds: 10});
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain('30 / 60 fps');
  });

  it('enforces per-frame-rate duration limits', () => {
    expect(validateTransparentRecording({plan: enabledPlan, format: 'prores', fps: 30, width: 1920, height: 1080, seconds: 300}).ok).toBe(true);
    const over30 = validateTransparentRecording({plan: enabledPlan, format: 'prores', fps: 30, width: 1920, height: 1080, seconds: 301});
    expect(over30.ok).toBe(false);
    expect(validateTransparentRecording({plan: enabledPlan, format: 'prores', fps: 60, width: 1920, height: 1080, seconds: 180}).ok).toBe(true);
    const over60 = validateTransparentRecording({plan: enabledPlan, format: 'prores', fps: 60, width: 1920, height: 1080, seconds: 181});
    expect(over60.ok).toBe(false);
    if (!over60.ok) expect(over60.message).toContain('180 秒');
  });

  it('blocks requests whose estimated output exceeds the configured output limit', () => {
    const plan = parseTransparentExportPlan({
      enabled: true,
      formats: {webm: true, prores: true},
      limits: {...DEFAULT_LIMITS, maxSecondsByFps: {30: 10000, 60: 10000}, maxOutputBytes: 1_000_000},
    });
    const result = validateTransparentRecording({plan, format: 'prores', fps: 30, width: 1920, height: 1080, seconds: 60});
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain('超过云端上限');
  });

  it('computes output size from the selected resolution', () => {
    expect(outputSizeForSettings('4k')).toEqual({width: 3840, height: 2160});
    expect(outputSizeForSettings('1080p')).toEqual({width: 1920, height: 1080});
    expect(outputSizeForSettings('preview', {width: 1280, height: 720})).toEqual({width: 1280, height: 720});
    expect(outputSizeForSettings(undefined, null)).toEqual({width: 1920, height: 1080});
  });

  it('estimates output size using measured 1080p per-fps rates', () => {
    expect(estimatedProResSize(30, 10, enabledPlan)).toBe(207_000_000);
    expect(estimatedProResSize(60, 10, enabledPlan)).toBe(414_000_000);
  });
});
