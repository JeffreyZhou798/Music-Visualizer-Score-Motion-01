export const DEFAULT_ELEVATION = Math.atan2(5.5, Math.hypot(3.4, 8.4)) * 180 / Math.PI;
export const DEFAULT_ROTATION = .12 * 180 / Math.PI;

export function normalizeElevation(value?: number) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(80, Math.max(15, value)) : DEFAULT_ELEVATION;
}
export function normalizeRotation(value?: number) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(25, Math.max(-25, value)) : DEFAULT_ROTATION;
}

/** Keep camera distance constant when changing elevation; preserve the original pose by default. */
export function cameraAngleOffset(elevation?: number) {
  const angle = normalizeElevation(elevation) * Math.PI / 180;
  const original = DEFAULT_ELEVATION * Math.PI / 180;
  const horizontal = Math.cos(angle) / Math.cos(original);
  return {x: -3.4 * horizontal, y: 5.5 * Math.sin(angle) / Math.sin(original), z: 8.4 * horizontal};
}
