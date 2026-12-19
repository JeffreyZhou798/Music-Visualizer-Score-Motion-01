export type RenderSize = {width: number; height: number; pixelRatio: number};

/** Resizing clears WebGL's current frame. Apply it only immediately before drawing. */
export function createFrameResize(apply: (size: RenderSize) => void) {
  let pending: RenderSize | undefined;
  let applied: RenderSize | undefined;
  return {
    request(size: RenderSize) {
      if (![size.width, size.height, size.pixelRatio].every(value => Number.isFinite(value) && value > 0)) return;
      pending = {width: Math.max(1, Math.floor(size.width)), height: Math.max(1, Math.floor(size.height)), pixelRatio: size.pixelRatio};
    },
    flush() {
      const size = pending;
      pending = undefined;
      if (!size || (applied?.width === size.width && applied.height === size.height && applied.pixelRatio === size.pixelRatio)) return false;
      apply(size);
      applied = size;
      return true;
    },
  };
}
