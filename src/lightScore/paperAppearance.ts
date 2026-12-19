/** Trim paper without scaling or translating the score's musical coordinates. */
export function paperLayout(width: number, height: number, left = 0, right = width) {
  if (!Number.isFinite(left) || !Number.isFinite(right) || right <= left) { left = 0; right = width; }
  // A small safety gutter protects antialiasing and fine strokes at the bounds.
  left = Math.max(0, left - 2); right = Math.min(width, right + 2);
  const margin = Math.max(8, (right - left) * .04);
  return {left, right, margin, width: right - left + margin * 2, height: height + 500, centerX: (left + right) / 2};
}

export function paperAppearance(value: string) {
  if (value === 'ivory' || value === 'white' || value === 'gray') return {
    paper: {ivory: '#f2ecdc', white: '#f5f5f2', gray: '#d6d7d8'}[value],
    ambient: '#ffffff', ambientStrength: .5, key: '#fffdf8', fill: '#ffffff',
    edge: '#aaa79f', fog: '#262628',
  };
  return {paper: '#b8a9c0', ambient: '#a89bbf', ambientStrength: .29, key: '#e7d4ec', fill: '#a67bcc', edge: '#8a7b94', fog: '#21172c'};
}
