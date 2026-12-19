export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
export type Hsv = {h: number; s: number; v: number};

export function hexToHsv(hex: string, fallbackHue = 0): Hsv {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = fallbackHue;
  if (d) h = ((max === r ? (g - b) / d : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 + 360) % 360;
  return {h, s: max ? d / max : 0, v: max};
}

export function hsvToHex({h, s, v}: Hsv): string {
  const hue = ((h % 360) + 360) % 360 / 60, c = clamp(v, 0, 1) * clamp(s, 0, 1);
  const x = c * (1 - Math.abs(hue % 2 - 1)), m = clamp(v, 0, 1) - c;
  const rgb = hue < 1 ? [c, x, 0] : hue < 2 ? [x, c, 0] : hue < 3 ? [0, c, x] : hue < 4 ? [0, x, c] : hue < 5 ? [x, 0, c] : [c, 0, x];
  return '#' + rgb.map(n => Math.round((n + m) * 255).toString(16).padStart(2, '0')).join('');
}

/** Snap to the control's step lattice without binary rounding drift. */
export function stepValue(value: number, delta: number, min: number, max: number, step: number) {
  return Number(clamp(min + Math.round((value + delta * step - min) / step) * step, min, max).toFixed(8));
}

/** Position a repeated digit strip in the requested direction, including carries. */
export function reelPositions(position: number, digit: number, rising: boolean) {
  const from = ((position % 10) + 10) % 10 + 10;
  let to = digit + 10;
  if (rising && to < from - .001) to += 10;
  if (!rising && to > from + .001) to -= 10;
  return {from, to};
}
