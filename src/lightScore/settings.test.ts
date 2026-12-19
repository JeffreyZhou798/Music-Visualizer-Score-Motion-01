import {expect,it} from 'vitest';
import {normalizeLongBounceSpeed,lightMotionParameters,normalizeLineMotion,normalizeLineTransition} from './settings';

it('lowers the whole bounce range, including allowing zero height at the minimum',()=>{
  expect(lightMotionParameters(0).height).toBe(0);
  expect(lightMotionParameters(.02).height).toBeCloseTo(.025);
  expect(lightMotionParameters(1).height).toBe(1.25);
  expect(lightMotionParameters(99).height).toBe(1.25);
});

it('restores both line modes and a modest default camera amplitude',()=>{
  expect(normalizeLineTransition('portal-transfer')).toBe('portal-transfer');
  expect(normalizeLineTransition('fade-transfer')).toBe('portal-transfer');
  expect(normalizeLineTransition(undefined)).toBe('gentle-flight');
  expect(normalizeLineMotion(undefined)).toBe(40);
  expect(normalizeLineMotion(0)).toBe(20);expect(normalizeLineMotion(900)).toBe(100);
});

it('restores the approved speed for old projects and rejects invalid imported settings',()=>{
  for(const value of [undefined,null,NaN,Infinity,'150'])expect(normalizeLongBounceSpeed(value)).toBe(100);
  expect(normalizeLongBounceSpeed(0)).toBe(50);
  expect(normalizeLongBounceSpeed(900)).toBe(200);
  expect(normalizeLongBounceSpeed(145)).toBe(145);
});
