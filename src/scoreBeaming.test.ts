import {beforeAll, describe, expect, it} from 'vitest';
import createModule from 'verovio/wasm';
import {VerovioToolkit} from 'verovio/esm';
import {beamBeatGroups, beamLevel, planMissingBeams} from './scoreBeaming';
import type {BeamNote} from './scoreBeaming';

const note = (id: string, onset: number, fields: Partial<BeamNote> = {}): BeamNote =>
  ({id, onset, duration: .5, level: 1, voice: '1', staff: 1, ...fields});

describe('missing beam inference', () => {
  it('pairs the four opening eighth notes by beat, like the Butterfly reference', () => {
    const notes = [note('a', 0), note('b', .5), note('c', 1), note('d', 1.5), note('e', 2, {duration: 1, level: 0})];
    expect(planMissingBeams(notes, '3', 4)).toEqual([
      {id: 'a', number: 1, value: 'begin'}, {id: 'b', number: 1, value: 'end'},
      {id: 'c', number: 1, value: 'begin'}, {id: 'd', number: 1, value: 'end'},
    ]);
    expect(notes.every(n => n.level === (n.id === 'e' ? 0 : 1))).toBe(true);
  });

  it('keeps voice and staff lanes independent', () => {
    const notes = [note('a', 0), note('b', .5), note('c', 0, {staff: 2}), note('d', .5, {staff: 2}),
      note('e', 0, {voice: '2'}), note('f', .5, {voice: '2'})];
    expect(planMissingBeams(notes, '3', 4).map(n => n.id)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
  });

  it('preserves explicit beams, chord engraving, and isolated flags', () => {
    expect(planMissingBeams([note('a', 0, {explicit: true}), note('b', .5)], '3', 4)).toEqual([]);
    expect(planMissingBeams([note('a', 0), note('b', .5, {chord: true})], '3', 4)).toEqual([]);
    expect(planMissingBeams([note('a', .5), note('b', 1)], '3', 4)).toEqual([]);
  });

  it('does not connect across rests, grace notes, gaps, or unsupported tuplets', () => {
    for (const middle of [note('x', .25, {duration: .25, blocked: true}), note('x', .25, {duration: 0, blocked: true})]) {
      expect(planMissingBeams([note('a', 0, {duration: .25, level: 2}), middle, note('b', .5)], '3', 4)).toEqual([]);
    }
    expect(planMissingBeams([note('a', 0, {duration: .25, level: 2}), note('b', .5)], '3', 4)).toEqual([]);
  });

  it('uses dotted-quarter groups in compound meter and explicit additive groups', () => {
    const notes = Array.from({length: 6}, (_, i) => note(String(i), i * .5));
    expect(planMissingBeams(notes, '6', 8).map(n => n.value)).toEqual(['begin', 'continue', 'end', 'begin', 'continue', 'end']);
    expect(beamBeatGroups('3+2', 8)).toEqual([1.5, 1]);
    expect(beamBeatGroups('5', 8)).toEqual([]);
    expect(beamBeatGroups('', 4)).toEqual([]);
  });

  it('adds secondary beams and partial hooks without joining separate beats', () => {
    const notes = [note('a', 0, {duration: .75}), note('b', .75, {duration: .25, level: 2}),
      note('c', 1, {duration: .25, level: 2}), note('d', 1.25, {duration: .25, level: 2})];
    const marks = planMissingBeams(notes, '3', 4);
    expect(marks).toContainEqual({id: 'b', number: 2, value: 'backward hook'});
    expect(marks).toContainEqual({id: 'c', number: 2, value: 'begin'});
    expect(marks).toContainEqual({id: 'd', number: 2, value: 'end'});
    expect(beamLevel('quarter')).toBe(0); expect(beamLevel('16th')).toBe(2);
  });
});

describe('Verovio beam engraving', () => {
  let toolkit: InstanceType<typeof VerovioToolkit>;
  beforeAll(async () => { toolkit = new VerovioToolkit(await createModule()); });

  it('renders the circled pair with one shared beam and unchanged note identities', () => {
    const notes = [note('n1', 0), note('n2', .5), note('n3', 1), note('n4', 1.5), note('n5', 2, {duration: 1, level: 0})];
    const render = (beamed: boolean) => {
      const marks = beamed ? planMissingBeams(notes, '3', 4) : [];
      const xml = `<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>4</divisions><key><fifths>4</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${notes.map(n =>
        `<note id="${n.id}"><pitch><step>E</step><octave>4</octave></pitch><duration>${n.duration * 4}</duration><voice>1</voice><type>${n.level ? 'eighth' : 'quarter'}</type>${marks.filter(m => m.id === n.id).map(m => `<beam number="${m.number}">${m.value}</beam>`).join('')}<lyric><syllabic>single</syllabic><text>la</text></lyric></note>`
      ).join('')}</measure></part></score-partwise>`;
      expect(toolkit.loadData(xml)).toBeTruthy();
      return toolkit.renderToSVG(1);
    };
    const original = render(false), grouped = render(true);
    expect(original.match(/class="beam"/g) ?? []).toHaveLength(0);
    expect(grouped.match(/class="beam"/g) ?? []).toHaveLength(2);
    expect(grouped.match(/class="flag"/g) ?? []).toHaveLength(0);
    for (const n of notes) expect(grouped).toContain(`id="${n.id}"`);
  });
});
