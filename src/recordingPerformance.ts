export function renderPixelRatio(deviceRatio: number, width: number, height: number, recording: boolean, fps: number) {
  const screenRatio = Math.min(deviceRatio || 1, 2);
  if (!recording) return screenRatio;
  const fpsLimit = fps >= 120 ? 1 : fps >= 60 ? 1.25 : 1.5;
  return Math.max(0.25, Math.min(screenRatio, fpsLimit, 1920 / width, 1080 / height));
}
