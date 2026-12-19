import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {beginVideoRecording, type RecordingState} from './videoRecorder';
import {captureDrawnFrame, usesDrawnFrames} from './canvasCapture';
import {resetTransparentExportPlanForTests, type TransparentExportFormat} from './transparentExport';

beforeEach(() => resetTransparentExportPlanForTests());
afterEach(() => vi.unstubAllGlobals());

function setup({width = 1920, height = 1080, fps = 60, mp4 = false, transparent = false, drawnFrames = false, transparentFormat = 'webm' as TransparentExportFormat, recordingSeconds = 0} = {}) {
  const encoderOptions: MediaRecorderOptions[] = [];
  const click = vi.fn();
  const videoTrack = {stop: vi.fn(), requestFrame: vi.fn()};
  const states: RecordingState[] = [];
  const messages: string[] = [];
  class FakeMediaStream {
    constructor(readonly tracks: unknown[] = []) {}
    getTracks() { return this.tracks; }
    getAudioTracks() { return this.tracks.filter(track => track !== videoTrack); }
    getVideoTracks() { return this.tracks.filter(track => track === videoTrack); }
  }
  class FakeMediaRecorder {
    static isTypeSupported(type: string) { return type === 'video/webm' || type === 'video/webm;codecs=vp9,opus' || (mp4 && type.startsWith('video/mp4')); }
    state = 'inactive';
    mimeType = 'video/webm';
    constructor(_stream: MediaStream, options: MediaRecorderOptions) { encoderOptions.push(options); this.mimeType = options.mimeType || 'video/webm'; }
    ondataavailable: ((event: {data: Blob}) => void) | null = null;
    onstop: (() => void) | null = null;
    onerror: (() => void) | null = null;
    start() { this.state = 'recording'; }
    stop() {
      this.state = 'inactive';
      this.ondataavailable?.({data: new Blob(['recorded frames'], {type: this.mimeType})});
      this.onstop?.();
    }
  }
  const link = {href: '', download: '', click};
  vi.stubGlobal('window', {MediaRecorder: FakeMediaRecorder, setTimeout: vi.fn()});
  vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
  vi.stubGlobal('MediaStream', FakeMediaStream);
  vi.stubGlobal('document', {createElement: () => link});
  const NativeURL = URL;
  class FakeURL extends NativeURL {}
  FakeURL.createObjectURL = vi.fn(() => 'blob:test');
  FakeURL.revokeObjectURL = vi.fn();
  vi.stubGlobal('URL', FakeURL);
  const captureStream = vi.fn(() => new FakeMediaStream([videoTrack]));
  const canvas = {width, height, captureStream} as unknown as HTMLCanvasElement;
  const audio = new FakeMediaStream([{}]) as unknown as MediaStream;
  const session = beginVideoRecording(canvas, audio, {
    onState: (state, message) => { states.push(state); if (message) messages.push(message); },
  }, '片段', fps, transparent, transparentFormat, drawnFrames, recordingSeconds);
  return {session, states, messages, click, link, videoTrack, encoderOptions, canvas, captureStream};
}

function jsonResponse(data: unknown, init: {ok?: boolean; status?: number} = {}) {
  return {
    ok: init.ok ?? true,
    status: init.status ?? 200,
    headers: {get: (name: string) => name.toLowerCase() === 'content-type' ? 'application/json; charset=utf-8' : null},
    json: async () => data,
  } as unknown as Response;
}

const validPlan = {
  enabled: true,
  formats: {webm: true, prores: true},
  limits: {
    fps: [30, 60], maxWidth: 1920, maxHeight: 1080,
    maxSecondsByFps: {30: 300, 60: 180},
    maxInputBytes: 629145600, maxOutputBytes: 8589934592,
    estimatedBytesPerSecond: {30: 20700000, 60: 41400000},
  },
};

it('records completed drawings explicitly and stops accepting them after saving', async () => {
  const {session, canvas, captureStream, videoTrack} = setup({drawnFrames: true});
  expect(captureStream).toHaveBeenCalledWith(0);
  expect(usesDrawnFrames(canvas)).toBe(true);
  expect(videoTrack.requestFrame).toHaveBeenCalledOnce();
  captureDrawnFrame(canvas); expect(videoTrack.requestFrame).toHaveBeenCalledTimes(2);
  session.stop(); await session.completion;
  captureDrawnFrame(canvas); expect(videoTrack.requestFrame).toHaveBeenCalledTimes(2);
  expect(usesDrawnFrames(canvas)).toBe(false);
  expect(videoTrack.stop).toHaveBeenCalledOnce();
});

it('saves the captured portion when recording is stopped early', async () => {
  const {session, states, click, link, videoTrack} = setup();
  session.stop();
  await session.completion;
  expect(states).toEqual(['recording', 'finalizing', 'downloaded']);
  expect(link.download).toMatch(/^片段-\d{4}-\d{2}-\d{2}\.webm$/);
  expect(click).toHaveBeenCalledOnce();
  expect(videoTrack.stop).toHaveBeenCalledOnce();
});

it('still discards the recording when canceled', async () => {
  const {session, states, click} = setup();
  session.cancel();
  await session.completion;
  expect(states).toEqual(['recording', 'canceled']);
  expect(click).not.toHaveBeenCalled();
});

it('lets a 4K MP4 encoder negotiate its codec level and receive the higher bitrate', async () => {
  const {session, encoderOptions, link} = setup({width: 3840, height: 2160, fps: 30, mp4: true});
  session.stop();
  await session.completion;
  expect(encoderOptions).toEqual([{mimeType: 'video/mp4;codecs=avc1,mp4a.40.2', videoBitsPerSecond: 32_000_000, audioBitsPerSecond: 192_000}]);
  expect(link.download).toMatch(/\.mp4$/);
});

it('downloads transparent WebM directly without calling the cloud service', async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  const {session, states, messages, click, link} = setup({transparent: true, transparentFormat: 'webm'});
  expect(messages.some(message => message.includes('下载透明 WebM'))).toBe(true);
  session.stop();
  await session.completion;
  expect(fetchMock).not.toHaveBeenCalled();
  expect(states.at(-1)).toBe('downloaded');
  expect(link.download).toMatch(/^片段-\d{4}-\d{2}-\d{2}\.webm$/);
  expect(messages.at(-1)).toContain('WebM（VP9 透明）');
  expect(click).toHaveBeenCalledOnce();
});

it('downloads only the converted MOV for a transparent ProRes recording', async () => {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === '/api/mov/config') return jsonResponse(validPlan);
    if (url === '/api/mov/jobs') return jsonResponse({sandboxId: 'mov-1', token: 'tok', deleteToken: 'del', baseUrl: 'https://sb.example'}, {status: 201});
    if (url.startsWith('https://sb.example/capture/')) return jsonResponse({ok: true});
    if (url.startsWith('https://sb.example/encode')) return jsonResponse({state: 'encoding'}, {status: 202});
    if (url === 'https://sb.example/status') return jsonResponse({state: 'ready', bytes: 4096, fileSent: true});
    if (url.startsWith('/api/mov/jobs/mov-1')) return jsonResponse({stopped: true});
    return jsonResponse({error: 'unexpected ' + url}, {ok: false, status: 500});
  });
  vi.stubGlobal('fetch', fetchMock);
  const {session, states, messages, click, link} = setup({transparent: true, transparentFormat: 'prores', recordingSeconds: 5});
  session.stop();
  await session.completion;
  expect(states.at(-1)).toBe('downloaded');
  expect(link.download).toMatch(/\.mov$/);
  expect(link.href).toContain('https://sb.example/file?token=tok&name=');
  expect(messages.some(message => message.includes('生成透明 MOV（云端）'))).toBe(true);
  expect(click).toHaveBeenCalledOnce();
});

it('preserves a labeled WebM backup and reports failure if cloud ProRes creation fails', async () => {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === '/api/mov/config') return jsonResponse(validPlan);
    return jsonResponse({error: '云端沙箱暂不可用'}, {ok: false, status: 503});
  }));
  const {session, states, link, click} = setup({transparent: true, transparentFormat: 'prores', recordingSeconds: 5});
  session.stop();
  await expect(session.completion).rejects.toThrow('备份不是透明成品');
  expect(states.at(-1)).toBe('error');
  expect(link.download).toContain('原始录制备份');
  expect(link.download).toMatch(/\.webm$/);
  expect(click).toHaveBeenCalledOnce();
});

it('reports failure with a WebM backup when the cloud plan is unavailable', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({enabled: false, formats: {webm: true, prores: false}, limits: validPlan.limits, reason: '云端 ProRes 未开启'})));
  const {session, states, link} = setup({transparent: true, transparentFormat: 'prores', recordingSeconds: 5});
  session.stop();
  await expect(session.completion).rejects.toThrow('备份不是透明成品');
  expect(states.at(-1)).toBe('error');
  expect(link.download).toContain('原始录制备份');
  expect(link.download).toMatch(/\.webm$/);
});
