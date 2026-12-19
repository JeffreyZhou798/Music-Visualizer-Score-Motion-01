import {expect, it} from 'vitest';
import {visualTime} from './visualTiming';
it('advances and delays only visual time, with a zero-compatible default', () => {
  expect(visualTime(2, 10)).toBe(2);
  expect(visualTime(2, 10, 100)).toBe(2.1);
  expect(visualTime(2, 10, -100)).toBe(1.9);
});
it('preserves a delayed intro and lets delayed final notes finish in the recording tail', () => {
  expect(visualTime(0, 10, -100)).toBe(-.1);
  expect(visualTime(10, 10, -500)).toBe(9.5);
  expect(visualTime(10, 10, -500, .5)).toBe(10);
  expect(visualTime(10, 10, 500, 2)).toBe(10);
});
it('bounds saved values and ignores non-finite offsets', () => {
  expect(visualTime(2, 10, 999)).toBe(2.5);
  expect(visualTime(2, 10, NaN)).toBe(2);
});
