import {describe, expect, it} from 'vitest';
import {performanceAt as classic, SCORE_SCALE} from './performance';
import {performanceAt as light} from './lightScore/performance';
import type {Activation} from './types';

// Butterfly Song, voice 2: the tied landing at beat 20 precedes the next
// attack at beat 24 (140 BPM). Its remaining 1.5 beats must not become a wait.
const tied: Activation = {
  eventId: 'visual-score-note-127', scoreId: 'score-note-127',
  time: 20 * 60 / 140, duration: 1.5 * 60 / 140, pitch: 64, velocity: 80,
  staff: 2, x: 1000, y: 140, system: 0, kind: 'sustain', visualOnly: true,
};
const next: Activation = {...tied, eventId: 'next', scoreId: 'next',
  time: 24 * 60 / 140, duration: .5 * 60 / 140, x: 1100, y: 420,
  system: 1, kind: 'attack', visualOnly: false};

describe.each([['classic', classic], ['light score', light]] as const)('%s sustained flight', (_, motion) => {
  it('keeps the first-row voice-2 tie moving across its following silence', () => {
    const interval = next.time - tied.time;
    let previous = motion([tied, next], tied.time).position;
    for (let frame = 1; frame < 100; frame++) {
      const state = motion([tied, next], tied.time + interval * frame / 100);
      expect(state.departing).toBe(true);
      expect(state.u).toBeCloseTo(frame / 100, 10);
      expect(Math.hypot(state.position[0] - previous[0], state.position[2] - previous[2])).toBeGreaterThan(.0001);
      previous = state.position;
    }
    expect(motion([tied, next], tied.time).position).toEqual([tied.x * SCORE_SCALE, .097, tied.y * SCORE_SCALE]);
    expect(motion([tied, next], next.time).position).toEqual([next.x * SCORE_SCALE, .097, next.y * SCORE_SCALE]);
  });

  it('flies a long attack at a steady horizontal speed in either row direction', () => {
    for (const direction of [-1, 1]) {
      const start = {...tied, kind: 'attack' as const, duration: 1};
      const target = {...next, time: start.time + 3, system: start.system, y: start.y, x: start.x + direction * 300};
      const samples = [.1, .5, .9].map(u => motion([start, target], start.time + u * 3));
      expect(samples.every(state => state.departing)).toBe(true);
      expect(samples[1].position[0] - samples[0].position[0]).toBeCloseTo(direction * 120 * SCORE_SCALE, 10);
      expect(samples[2].position[0] - samples[1].position[0]).toBeCloseTo(direction * 120 * SCORE_SCALE, 10);
    }
  });

  it('keeps short-note rests and the exact arrival on the next attack', () => {
    const short = {...tied, duration: .1, kind: 'attack' as const};
    const held = motion([short, next], short.time + .3);
    expect(held.departing).toBe(false);
    expect(held.position[0]).toBe(short.x * SCORE_SCALE);
    expect(motion([short, next], next.time - .3).departing).toBe(true);
    expect(motion([short, next], next.time).position).toEqual([next.x * SCORE_SCALE, .097, next.y * SCORE_SCALE]);
  });
});
