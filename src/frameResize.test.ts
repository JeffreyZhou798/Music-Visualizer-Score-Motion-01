import {expect, it, vi} from 'vitest';
import {createFrameResize} from './frameResize';

it('keeps the last frame visible when a resize notification arrives after drawing', () => {
  let visible = 'score';
  const resize = createFrameResize(() => { visible = 'blank'; });
  resize.request({width: 3840, height: 2160, pixelRatio: 1});
  // A layout notification must leave the completed frame intact until the next RAF.
  expect(visible).toBe('score');
  expect(resize.flush()).toBe(true);
  visible = 'new score';
  resize.request({width: 3840, height: 2160, pixelRatio: 1});
  expect(resize.flush()).toBe(false);
  expect(visible).toBe('new score');
});

it('coalesces layout changes and ignores duplicate and subpixel-only notifications', () => {
  const apply = vi.fn();
  const resize = createFrameResize(apply);
  resize.request({width: 800.2, height: 450.2, pixelRatio: 2});
  resize.request({width: 900.1, height: 500.1, pixelRatio: 2});
  resize.flush();
  expect(apply).toHaveBeenCalledExactlyOnceWith({width: 900, height: 500, pixelRatio: 2});
  resize.request({width: 900.8, height: 500.8, pixelRatio: 2});
  expect(resize.flush()).toBe(false);
  expect(apply).toHaveBeenCalledTimes(1);
});

it('preserves a usable buffer through hidden layouts and invalid dimensions', () => {
  const apply = vi.fn();
  const resize = createFrameResize(apply);
  resize.request({width: 1920, height: 1080, pixelRatio: 1});
  resize.flush();
  for (const value of [0, -1, NaN, Infinity]) {
    resize.request({width: value, height: 1080, pixelRatio: 1});
    resize.request({width: 1920, height: value, pixelRatio: 1});
    resize.request({width: 1920, height: 1080, pixelRatio: value});
  }
  expect(resize.flush()).toBe(false);
  expect(apply).toHaveBeenCalledTimes(1);
});

it('applies resolution and pixel-density changes together on the next drawing frame', () => {
  const apply = vi.fn();
  const resize = createFrameResize(apply);
  resize.request({width: 1000, height: 700, pixelRatio: 2});
  resize.flush();
  resize.request({width: 1000, height: 700, pixelRatio: 1});
  expect(apply).toHaveBeenCalledTimes(1);
  resize.flush();
  expect(apply).toHaveBeenLastCalledWith({width: 1000, height: 700, pixelRatio: 1});
  resize.request({width: 3840, height: 2160, pixelRatio: 1});
  resize.flush();
  expect(apply).toHaveBeenLastCalledWith({width: 3840, height: 2160, pixelRatio: 1});
});
