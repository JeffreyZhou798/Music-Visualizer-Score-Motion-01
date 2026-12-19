import {describe, expect, it} from 'vitest';
import {recordingFilename, supportedRecordingTypes, recordingQuality} from './videoRecorder';

const mp4 = 'video/mp4;codecs=avc1,mp4a.40.2';
const webm = 'video/webm;codecs=vp9,opus';

describe('video recording format selection', () => {
  it('prefers MP4 with explicit AAC audio and keeps WebM as a fallback', () => {
    expect(supportedRecordingTypes(() => true)).toEqual([
      mp4,
      webm,
      'video/webm',
      'video/mp4',
    ]);
  });

  it('offers WebM when the browser cannot encode MP4', () => {
    expect(supportedRecordingTypes(type => type.startsWith('video/webm'))).toEqual([
      webm,
      'video/webm',
    ]);
  });

  it('never chooses a bare video/mp4 ahead of explicit AAC MP4 or WebM', () => {
    const all = supportedRecordingTypes(() => true);
    expect(all[0]).toBe('video/mp4;codecs=avc1,mp4a.40.2');
    expect(all.indexOf('video/mp4')).toBeGreaterThan(all.indexOf('video/webm;codecs=vp9,opus'));
    expect(all.indexOf('video/mp4')).toBeGreaterThan(all.indexOf('video/webm'));
    // Generic MP4 is only a last resort when WebM is unavailable (e.g. Safari).
    expect(supportedRecordingTypes(type => type === 'video/mp4')).toEqual(['video/mp4']);
  });

  it('reports no recording option when the browser supports neither format', () => {
    expect(supportedRecordingTypes(() => false)).toEqual([]);
  });

  it('keeps the title in the filename and matches the detected container', () => {
    const date = new Date('2026-09-28T00:00:00.000Z');
    expect(recordingFilename('久石让《Summer》合奏版', mp4, date)).toBe('久石让《Summer》合奏版-2026-09-28.mp4');
    expect(recordingFilename('A/B: C', webm, date)).toBe('A-B- C-2026-09-28.webm');
    expect(recordingFilename('?', webm, date)).toBe('--2026-09-28.webm');
  });
});

it('uses valid capture rates and scales bitrate with frame rate', () => {
  expect(recordingQuality(30)).toEqual({fps: 30, videoBitsPerSecond: 8_000_000});
  expect(recordingQuality(60)).toEqual({fps: 60, videoBitsPerSecond: 10_000_000});
  expect(recordingQuality(120)).toEqual({fps: 120, videoBitsPerSecond: 14_000_000});
  expect(recordingQuality(NaN).fps).toBe(60);
  expect(recordingQuality(-1).fps).toBe(60);
});

it('allocates more video detail for a 4K drawing buffer without changing the capture rate', () => {
  expect(recordingQuality(30, 3840, 2160)).toEqual({fps: 30, videoBitsPerSecond: 32_000_000});
  expect(recordingQuality(60, 3840, 2160)).toEqual({fps: 60, videoBitsPerSecond: 40_000_000});
  expect(recordingQuality(30, 0, 0)).toEqual(recordingQuality(30));
});

it('requires VP9 WebM for transparent recordings and never falls back to opaque MP4', () => {
  expect(supportedRecordingTypes(() => true, true)).toEqual([webm]);
  expect(supportedRecordingTypes(type => type.startsWith('video/mp4'), true)).toEqual([]);
});

it('names the editing-compatible transparent file as MOV', () => {
  expect(recordingFilename('透明乐谱', 'video/quicktime', new Date('2026-11-17T00:00:00Z'))).toBe('透明乐谱-2026-11-17.mov');
});

it('names the browser transparent recording as WebM', () => {
  expect(recordingFilename('透明乐谱', 'video/webm', new Date('2026-11-17T00:00:00Z'))).toBe('透明乐谱-2026-11-17.webm');
});
