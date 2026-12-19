import {expect, it} from 'vitest';
import {cameraAngleOffset, normalizeElevation, normalizeRotation} from './cameraAngles';

it('retains the existing camera pose and rotation for old saved examples', () => {
  const offset = cameraAngleOffset();
  expect(offset.x).toBeCloseTo(-3.4); expect(offset.y).toBeCloseTo(5.5); expect(offset.z).toBeCloseTo(8.4);
  expect(normalizeRotation() * Math.PI / 180).toBeCloseTo(.12);
});

it('changes elevation without changing camera distance or horizontal bearing', () => {
  const distance = Math.hypot(-3.4, 5.5, 8.4);
  for (const angle of [15, 30, 60, 80]) {
    const {x, y, z} = cameraAngleOffset(angle);
    expect(Math.hypot(x, y, z)).toBeCloseTo(distance);
    expect(x / z).toBeCloseTo(-3.4 / 8.4);
    expect(Math.atan2(y, Math.hypot(x, z)) * 180 / Math.PI).toBeCloseTo(angle);
  }
});

it('keeps invalid and extreme saved settings within a usable viewing range', () => {
  expect(normalizeElevation(NaN)).toBe(normalizeElevation());
  expect(normalizeRotation(Infinity)).toBe(normalizeRotation());
  expect(normalizeElevation(-90)).toBe(15); expect(normalizeElevation(180)).toBe(80);
  expect(normalizeRotation(-90)).toBe(-25); expect(normalizeRotation(90)).toBe(25);
});
