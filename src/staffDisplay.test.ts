import {describe, expect, it} from 'vitest';
import {staffColor} from './staffDisplay';

describe('independent staff colors', () => {
  const legacy = {violet: '#bda0ff', amber: '#ffbc6d'};
  it('keeps existing two-staff project colors', () => {
    expect([1, 2].map(staff => staffColor(staff, 2, legacy))).toEqual([legacy.violet, legacy.amber]);
  });
  it('uses three independent colors after saving and loading settings', () => {
    const saved = JSON.parse(JSON.stringify({...legacy, staffColors: {1: '#ff0000', 2: '#00ff00', 3: '#0000ff'}}));
    expect([1, 2, 3].map(staff => staffColor(staff, 3, saved))).toEqual(['#ff0000', '#00ff00', '#0000ff']);
    saved.staffColors[2] = '#abcdef';
    expect([1, 2, 3].map(staff => staffColor(staff, 3, saved))).toEqual(['#ff0000', '#abcdef', '#0000ff']);
  });
  it('falls back to a valid color for malformed imported colors', () => {
    expect(staffColor(1, 3, {...legacy, staffColors: {1: 'broken'}})).toBe('#78dcff');
  });
});
