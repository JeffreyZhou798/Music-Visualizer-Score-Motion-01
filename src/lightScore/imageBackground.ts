import * as THREE from 'three';

/** UV crop for a fixed, centered cover image, independent of the score camera. */
export function coverCrop(imageAspect: number, frameAspect: number) {
  const x = Math.min(1, frameAspect / imageAspect);
  const y = Math.min(1, imageAspect / frameAspect);
  return {x, y, offsetX: (1 - x) / 2, offsetY: (1 - y) / 2};
}

export function createImageBackground(scene: THREE.Scene, table: THREE.Object3D) {
  const original = scene.background;
  const intensity = scene.backgroundIntensity;
  let source: string | undefined, texture: THREE.Texture | undefined;
  let revision = 0, generation = 0, disposed = false, aspect = 16 / 9, dim = 25;
  const resize = (frameAspect: number) => {
    aspect = frameAspect;
    if (!texture) return;
    const image = texture.image as HTMLImageElement;
    const crop = coverCrop(image.width / image.height, aspect);
    texture.repeat.set(crop.x, crop.y);
    texture.offset.set(crop.offsetX, crop.offsetY);
    texture.updateMatrix();
  };
  const reset = () => {
    scene.background = original; scene.backgroundIntensity = intensity; table.visible = true;
    texture?.dispose(); texture = undefined; revision++;
  };
  return {
    get revision() { return revision; },
    resize,
    set(url: string | undefined, darken: number) {
      dim = THREE.MathUtils.clamp(Number.isFinite(darken) ? darken : 25, 0, 100);
      if (texture) scene.backgroundIntensity = 1 - dim / 100;
      if (url === source || disposed) return;
      source = url; const token = ++generation;
      if (!url) { reset(); return; }
      new THREE.TextureLoader().load(url, loaded => {
        if (disposed || token !== generation) { loaded.dispose(); return; }
        texture?.dispose(); texture = loaded;
        texture.colorSpace = THREE.SRGBColorSpace;
        scene.background = texture; scene.backgroundIntensity = 1 - dim / 100;
        table.visible = false; resize(aspect); revision++;
      }, undefined, () => { if (!disposed && token === generation) { source = undefined; reset(); } });
    },
    dispose() { disposed = true; generation++; texture?.dispose(); },
  };
}
