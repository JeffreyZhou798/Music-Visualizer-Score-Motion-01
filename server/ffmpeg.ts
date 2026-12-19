export const SUPPORTED_FPS = [30, 60] as const;

export function proResArguments(input: string, output: string, fps: number, duration: number): string[] {
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('录制时长无效。');
  if (!(SUPPORTED_FPS as readonly number[]).includes(fps)) throw new Error('无效的录制帧率。');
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

export function packetTimelineArguments(input: string): string[] {
  return ['-v', 'error', '-show_entries', 'packet=pts_time,duration_time', '-of', 'csv=p=0', input];
}

export function streamProbeArguments(output: string): string[] {
  return ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,profile,pix_fmt', '-of', 'default=nw=1', output];
}

export function alphaCheckArguments(output: string): string[] {
  return ['-v', 'error', '-i', output, '-vf', 'alphaextract,signalstats,metadata=print:file=-', '-frames:v', '1', '-f', 'null', '-'];
}

/** MediaRecorder WebM files often lack a reliable container Duration; use the longest packet timeline. */
export function parsePacketTimeline(csv: string): number {
  let duration = 0;
  for (const line of csv.split(/\r?\n/)) {
    const [startText, lengthText] = line.split(',');
    const start = Number(startText);
    if (!Number.isFinite(start)) continue;
    const length = Number(lengthText);
    duration = Math.max(duration, start + (Number.isFinite(length) ? length : 0));
  }
  return duration;
}

export type StreamProbeInfo = {
  codecName?: string;
  profile?: string;
  pixFmt?: string;
};

export function parseStreamProbe(text: string): StreamProbeInfo {
  const info: StreamProbeInfo = {};
  for (const line of text.split(/\r?\n/)) {
    const [rawKey, ...rest] = line.split('=');
    const value = rest.join('=').trim();
    if (!value) continue;
    const key = rawKey.trim();
    if (key === 'codec_name') info.codecName = value;
    else if (key === 'profile') info.profile = value;
    else if (key === 'pix_fmt') info.pixFmt = value;
  }
  return info;
}

export function parseAlphaSignalStats(text: string): {alphaMin?: number; alphaMax?: number} {
  const yMin = text.match(/lavfi\.signalstats\.YMIN=(\d+)/) || text.match(/YMIN=(\d+)/);
  const yMax = text.match(/lavfi\.signalstats\.YMAX=(\d+)/) || text.match(/YMAX=(\d+)/);
  const result: {alphaMin?: number; alphaMax?: number} = {};
  if (yMin) result.alphaMin = Number(yMin[1]);
  if (yMax) result.alphaMax = Number(yMax[1]);
  return result;
}
