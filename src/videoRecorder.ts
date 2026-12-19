import {convertTransparentProRes, type TransparentExportFormat} from './transparentExport';
import {createCanvasCapture,captureDrawnFrame} from './canvasCapture';

export type RecordingState = 'idle' | 'preparing' | 'recording' | 'finalizing' | 'downloaded' | 'canceled' | 'error';
export type RecorderCallbacks = {onState: (state: RecordingState, message?: string) => void};

const MIME_TYPES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm',
];

export function supportedRecordingTypes(isTypeSupported: (mimeType: string) => boolean, transparent = false) {
  return (transparent ? ['video/webm;codecs=vp9,opus'] : MIME_TYPES).filter(isTypeSupported);
}

export function recordingFilename(title: string, mimeType: string, date = new Date()) {
  const extension = /quicktime|prores/i.test(mimeType) ? 'mov' : mimeType.toLowerCase().includes('mp4') ? 'mp4' : 'webm';
  const safeTitle = title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').trim() || 'score-motion';
  return `${safeTitle}-${date.toISOString().slice(0, 10)}.${extension}`;
}

export function recordingQuality(requestedFps = 60, width = 1920, height = 1080) {
  const fps = requestedFps === 30 || requestedFps === 60 || requestedFps === 120 ? requestedFps : 60;
  const baseBitrate = fps === 30 ? 8_000_000 : fps === 60 ? 10_000_000 : 14_000_000;
  const pixels = width * height;
  const pixelScale = width > 0 && height > 0 && Number.isFinite(pixels) ? Math.max(1, pixels / (1920 * 1080)) : 1;
  return {fps, videoBitsPerSecond: Math.round(baseBitrate * pixelScale)};
}

export function beginVideoRecording(canvas: HTMLCanvasElement, audio: MediaStream, callbacks: RecorderCallbacks, title = 'score-motion', requestedFps = 60, transparent = false, transparentFormat: TransparentExportFormat = 'webm', drawnFrames = false, recordingSeconds = 0) {
  if (!canvas.captureStream) throw new Error('当前浏览器不支持从画布录制视频。');
  if (!window.MediaRecorder) throw new Error('当前浏览器不支持 MediaRecorder 视频录制。');
  const audioTracks = audio.getAudioTracks();
  if (!audioTracks.length) throw new Error('录制音轨尚未准备好，请先点击播放后再试。');
  const quality = recordingQuality(requestedFps, canvas.width, canvas.height);
  // Let the browser negotiate an AVC level for 4K and high frame rates.
  const supported = supportedRecordingTypes(type => MediaRecorder.isTypeSupported(type), transparent)
    .filter(type => (quality.fps === 30 && canvas.width <= 1920 && canvas.height <= 1080) || !type.includes('avc1.42E01E'));
  // Keep AAC audio while allowing the browser to select a suitable AVC level for 4K.
  const adaptiveMp4 = 'video/mp4;codecs=avc1,mp4a.40.2';
  if (!transparent && (canvas.width > 1920 || canvas.height > 1080) && MediaRecorder.isTypeSupported(adaptiveMp4)) supported.unshift(adaptiveMp4);
  if (!supported.length) throw new Error(transparent ? '当前浏览器不支持透明 WebM 录制，请使用新版 Chrome，或切换绿幕后录制。' : '当前浏览器没有可用的 MP4 或 WebM 录制格式。');
  const capture = createCanvasCapture(canvas,quality.fps,drawnFrames);
  const video = capture.stream;
  const stream = new MediaStream([...video.getVideoTracks(), ...audioTracks]);
  let recorder: MediaRecorder | undefined;
  let cancelled = false;
  const chunks: Blob[] = [];
  const conversion = new AbortController();
  const completion = new Promise<void>((resolve, reject) => {
    let lastError: unknown;
    for (const mimeType of supported) {
      try {
        recorder = new MediaRecorder(stream, {mimeType, videoBitsPerSecond: quality.videoBitsPerSecond, audioBitsPerSecond: 192_000});
        break;
      } catch (error) { lastError = error; }
    }
    if (!recorder) {
      capture.release();
      reject(new Error(`浏览器无法初始化视频编码器：${lastError instanceof Error ? lastError.message : '未知错误'}`));
      callbacks.onState('error', '视频编码器无法启动。');
      return;
    }
    const active = recorder;
    active.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    active.onerror = () => { capture.release(); callbacks.onState('error', '视频编码中断，请缩短录制时长后重试。'); reject(new Error('视频编码中断。')); };
    active.onstop = () => { void (async () => {
      capture.release();
      if (cancelled) { chunks.length = 0; callbacks.onState('canceled', '录制已取消，没有下载文件。'); resolve(); return; }
      const mimeType = active.mimeType || chunks.find(chunk => chunk.type)?.type || '';
      if (!mimeType || !chunks.length) { callbacks.onState('error', '浏览器没有生成可下载的视频数据。'); reject(new Error('没有录制到有效视频数据。')); return; }
      const blob = new Blob(chunks, {type: mimeType});
      chunks.length = 0;
      const download = (url: string, filename: string) => {
        const link = document.createElement('a');
        link.href = url; link.download = filename; link.click();
      };
      try {
        if (transparent && transparentFormat === 'webm') {
          const filename = recordingFilename(title, 'video/webm');
          const url = URL.createObjectURL(blob);
          download(url, filename);
          callbacks.onState('downloaded', `${filename} · ${(blob.size / 1024 / 1024).toFixed(1)} MB · WebM（VP9 透明）· 已开始下载`);
          window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
        } else if (transparent) {
          const filename = recordingFilename(title, 'video/quicktime');
          const output = await convertTransparentProRes(blob, {
            fps: quality.fps,
            width: canvas.width,
            height: canvas.height,
            seconds: recordingSeconds > 0 ? recordingSeconds : 0,
          }, filename, conversion.signal, message => callbacks.onState('finalizing', message));
          if (cancelled) { callbacks.onState('canceled', '转换已取消。'); resolve(); return; }
          download(output.url, filename);
          // Keep polling in the background; the sandbox stops only after the
          // full MOV has been delivered, not after a fixed delay.
          void output.waitForDownload().catch(() => {});
          const probe = output.probe;
          const alphaNote = probe && typeof probe.alphaMin === 'number' && typeof probe.alphaMax === 'number'
            ? ` · alpha 校验：${probe.alphaMin}–${probe.alphaMax}`
            : probe?.pixFmt ? ` · ${probe.pixFmt}` : '';
          callbacks.onState('downloaded', `${filename} · ${(output.bytes / 1024 / 1024).toFixed(1)} MB · ProRes 4444 透明 MOV${alphaNote} · 已开始下载`);
        } else {
          const url = URL.createObjectURL(blob);
          const filename = recordingFilename(title, mimeType);
          download(url, filename);
          window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
          callbacks.onState('downloaded', `${filename} · ${(blob.size / 1024 / 1024).toFixed(1)} MB · ${mimeType}`);
        }
        resolve();
      } catch (error) {
        if (cancelled) { callbacks.onState('canceled', '转换已取消，没有下载文件。'); resolve(); return; }
        // Preserve the completed capture if cloud conversion fails after a long recording.
        const backup = URL.createObjectURL(blob);
        download(backup, recordingFilename(`${title}-原始录制备份`, mimeType));
        window.setTimeout(() => URL.revokeObjectURL(backup), 30_000);
        const message = `透明视频生成失败：${error instanceof Error ? error.message : String(error)} 原始 WebM 备份已开始下载（备份不是透明成品）。`;
        callbacks.onState('error', message); reject(new Error(message));
      }
    })(); };
    try {
      active.start(1000);
      captureDrawnFrame(canvas);
      callbacks.onState('recording', `目标 ${quality.fps} fps · ${transparent ? `结束后自动${transparentFormat === 'webm' ? '下载透明 WebM' : '生成透明 MOV（云端）'}` : active.mimeType || supported[0]}`);
    } catch (error) {
      capture.release();
      callbacks.onState('error', '无法开始视频录制。');
      reject(error);
    }
  });
  return {
    completion,
    stop() { if (recorder?.state === 'recording') { callbacks.onState('finalizing', '正在整理视频文件…'); recorder.stop(); } },
    cancel() { cancelled = true; conversion.abort(); if (recorder?.state === 'recording') recorder.stop(); },
  };
}
