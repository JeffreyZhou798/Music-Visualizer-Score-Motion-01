import {describe, expect, it} from 'vitest';
import {
  alphaCheckArguments,
  packetTimelineArguments,
  parseAlphaSignalStats,
  parsePacketTimeline,
  parseStreamProbe,
  proResArguments,
  streamProbeArguments,
  SUPPORTED_FPS,
} from './ffmpeg';

describe('proResArguments', () => {
  it('keeps the validated ProRes 4444 alpha software encoding flags', () => {
    const args = proResArguments('capture.webm', 'out.mov', 30, 12.5);
    expect(SUPPORTED_FPS).toEqual([30, 60]);
    expect(args.at(-1)).toBe('out.mov');
    expect(args).toContain('prores_ks');
    expect(args.slice(args.indexOf('-c:v', args.indexOf('-i'))).slice(0, 7)).toEqual(['-c:v', 'prores_ks', '-profile:v', '4', '-alpha_bits', '16', '-vendor']);
    expect(args).toContain('fps=30,format=yuva444p10le,tpad=stop_mode=clone:stop=-1');
    expect(args).toContain('pcm_s16le');
    expect(args[args.indexOf('-progress') + 1]).toBe('pipe:1');
    expect(args).not.toContain('hevc_videotoolbox');
    expect(args).not.toContain('video/webm');
  });

  it('rejects unsupported frame rates and invalid durations', () => {
    expect(() => proResArguments('in', 'out', 120, 5)).toThrow('无效的录制帧率');
    expect(() => proResArguments('in', 'out', 30, 0)).toThrow('录制时长无效');
    expect(() => proResArguments('in', 'out', 60, Number.NaN)).toThrow('录制时长无效');
  });
});

describe('ffmpeg parsers', () => {
  it('parses the packet timeline like the local exporter', () => {
    expect(parsePacketTimeline('0.000000,0.033367\n4.966667,0.033367\n')).toBeCloseTo(5.000034, 5);
    expect(parsePacketTimeline('0.00,N/A\r\n2.5,0.5\r\n')).toBe(3);
    expect(parsePacketTimeline('')).toBe(0);
  });

  it('parses stream probe output', () => {
    expect(parseStreamProbe('codec_name=prores\nprofile=Profile 4\npix_fmt=yuva444p10le\n')).toEqual({
      codecName: 'prores', profile: 'Profile 4', pixFmt: 'yuva444p10le',
    });
  });

  it('parses alpha signalstats metadata', () => {
    expect(parseAlphaSignalStats('lavfi.signalstats.YMIN=0\nlavfi.signalstats.YMAX=255\n')).toEqual({alphaMin: 0, alphaMax: 255});
    expect(parseAlphaSignalStats('nothing here')).toEqual({});
  });

  it('builds the capture/probe/alpha argument lists', () => {
    expect(packetTimelineArguments('capture.webm')).toContain('packet=pts_time,duration_time');
    expect(streamProbeArguments('out.mov')).toContain('stream=codec_name,profile,pix_fmt');
    const alpha = alphaCheckArguments('out.mov');
    expect(alpha).toContain('alphaextract,signalstats,metadata=print:file=-');
    expect(alpha.at(-1)).toBe('-');
  });
});
