/** Positive offsets advance the picture; negative offsets delay it. Audio is untouched. */
export function visualTime(playback: number, duration: number, offsetMs = 0, endTail = 0) {
  const offset = Number.isFinite(offsetMs) ? Math.max(-500, Math.min(500, offsetMs)) : 0;
  return Math.min(duration, playback + offset / 1000 + (playback >= duration ? endTail : 0));
}
