import {afterEach, expect, it, vi} from 'vitest';
import * as THREE from 'three';
import {coverCrop, createImageBackground} from './imageBackground';

afterEach(() => vi.restoreAllMocks());

it('crops the center without stretching in wide and portrait frames', () => {
  expect(coverCrop(2, 1)).toEqual({x: .5, y: 1, offsetX: .25, offsetY: 0});
  expect(coverCrop(1, 2)).toEqual({x: 1, y: .5, offsetX: 0, offsetY: .25});
  expect(coverCrop(16 / 9, 16 / 9)).toEqual({x: 1, y: 1, offsetX: 0, offsetY: 0});
});

function setup() {
  const loads: Array<(texture: THREE.Texture) => void> = [];
  vi.spyOn(THREE.TextureLoader.prototype, 'load').mockImplementation((_url, onLoad) => {
    loads.push(onLoad!); return new THREE.Texture();
  });
  const scene = new THREE.Scene(), table = new THREE.Object3D();
  scene.background = new THREE.Color('#17111f');
  const original = scene.background;
  const background = createImageBackground(scene, table);
  const image = () => { const texture = new THREE.Texture(); texture.image = {width: 2000, height: 1000}; return texture; };
  return {loads, scene, table, original, background, image};
}

it('retains the default scene until ready, then hides only the table and restores it on removal', () => {
  const {loads, scene, table, original, background, image} = setup();
  const paper = new THREE.Object3D(); scene.add(paper);
  background.set('image', 25);
  expect(scene.background).toBe(original); expect(table.visible).toBe(true);
  const texture = image(); loads[0](texture);
  expect(scene.background).toBe(texture); expect(table.visible).toBe(false);
  expect(paper.visible).toBe(true); expect(scene.backgroundIntensity).toBe(.75);
  background.resize(1);
  expect(texture.repeat.x).toBe(.5); expect(texture.offset.x).toBe(.25);
  background.set('image', 60); expect(scene.backgroundIntensity).toBe(.4);
  background.set(undefined, 60);
  expect(scene.background).toBe(original); expect(table.visible).toBe(true);
  expect(scene.backgroundIntensity).toBe(1);
});

it('discards stale image loads after switching, removal, and disposal', () => {
  const {loads, scene, original, background, image} = setup();
  background.set('first', 0); background.set('second', 0);
  const stale = image(), dispose = vi.spyOn(stale, 'dispose'); loads[0](stale);
  expect(dispose).toHaveBeenCalledOnce(); expect(scene.background).toBe(original);
  background.set(undefined, 0); loads[1](image()); expect(scene.background).toBe(original);
  background.set('third', 0); background.dispose(); loads[2](image());
  expect(scene.background).toBe(original);
});
