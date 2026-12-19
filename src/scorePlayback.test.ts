import {beforeAll, expect, it} from 'vitest';
import createModule from 'verovio/wasm';
import {VerovioToolkit} from 'verovio/esm';
import {Midi} from '@tonejs/midi';
import {generatedMidiFile, scorePlaybackEvents} from './scorePlayback';
import type {PlaybackNote} from './scorePlayback';

let toolkit: InstanceType<typeof VerovioToolkit>;
beforeAll(async () => { toolkit = new VerovioToolkit(await createModule()); });

const note = (id: string, pitch = 'C', extra = '') => `<note id="${id}">${extra}<pitch><step>${pitch}</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>`;
const score = (measures: string) => `<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${measures}</measure></part></score-partwise>`;
function render(xml: string, notes: PlaybackNote[]) {
  toolkit.resetOptions(); toolkit.resetXmlIdSeed(1);
  expect(toolkit.loadData(xml)).toBeTruthy();
  const base64 = toolkit.renderToMIDI();
  const midi = new Midi(Buffer.from(base64, 'base64'));
  const geometry = new Map(notes.map((n, i) => [n.id, {x: i * 100, y: n.staff * 50, system: 0}]));
  const events = scorePlaybackEvents(notes, geometry, toolkit.renderToTimemap(), toolkit.renderToExpansionMap());
  return {base64, midi, events};
}

it('keeps chord and same-pitch voice landings on their own engraved IDs', () => {
  const voiced = (id: string, pitch: string, voice: number, chord = '') => note(id, pitch, chord)
    .replace('<type>', `<voice>${voice}</voice><type>`).replace('</note>', `<staff>${voice}</staff></note>`);
  const xml = score(voiced('a', 'C', 1) + voiced('b', 'E', 1, '<chord/>')
    + '<backup><duration>4</duration></backup>' + voiced('c', 'C', 2)).replace('</time>', '</time><staves>2</staves>');
  const result = render(xml,
    [{id: 'a', pitch: 60, staff: 1}, {id: 'b', pitch: 64, staff: 1}, {id: 'c', pitch: 60, staff: 2}]);
  expect(result.events.map(e => [e.scoreId, e.time, e.duration, e.x, e.staff]))
    .toEqual([['a', 0, 2, 0, 1], ['b', 0, 2, 100, 1], ['c', 0, 2, 200, 2]]);
});

it('follows tempo changes using the same clock as generated MIDI', () => {
  const {midi, events} = render(score('<direction><sound tempo="60"/></direction>' + note('a')
    + '</measure><measure number="2"><direction><sound tempo="120"/></direction>' + note('b', 'D')),
  [{id: 'a', pitch: 60, staff: 1}, {id: 'b', pitch: 62, staff: 1}]);
  expect(events.map(e => [e.time, e.duration])).toEqual([[0, 4], [4, 2]]);
  expect(midi.tracks[0].notes.map(n => n.time)).toEqual(events.map(e => e.time));
});

it('maps repeated passages back to original noteheads and retains tie-continuation landings', () => {
  const tied = (id: string, type: string) => note(id).replace('</note>', `<tie type="${type}"/><notations><tied type="${type}"/></notations></note>`);
  const {midi, events} = render(score('<barline location="left"><repeat direction="forward"/></barline>'
    + tied('a', 'start') + '</measure><measure number="2">' + tied('b', 'stop')
    + '<barline location="right"><repeat direction="backward"/></barline></measure><measure number="3">' + note('c', 'E')),
  [{id: 'a', pitch: 60, staff: 1}, {id: 'b', pitch: 60, staff: 1, tieStop: true}, {id: 'c', pitch: 64, staff: 1}]);
  expect(events.map(e => [e.scoreId, e.time, e.duration])).toEqual([['a', 0, 2], ['b', 2, 2], ['a', 4, 2], ['b', 6, 2], ['c', 8, 2]]);
  expect(events.filter(e => e.visualOnly).map(e => e.time)).toEqual([2, 6]);
  expect(midi.tracks[0].notes.map(n => n.time)).toEqual(events.filter(e => !e.visualOnly).map(e => e.time));
});

it('preserves leading rests instead of skipping to the first sounding note', () => {
  const xml = score('<note><rest/><duration>4</duration><type>whole</type></note></measure><measure number="2">' + note('a'));
  const {midi, events} = render(xml, [{id: 'a', pitch: 60, staff: 1}]);
  expect(events[0].time).toBe(2); expect(midi.tracks[0].notes[0].time).toBe(2);
});

it('can restore the internal performance from a serialized project without an uploaded MIDI', async () => {
  const {base64, midi} = render(score(note('a')), [{id: 'a', pitch: 60, staff: 1}]);
  const restored = JSON.parse(JSON.stringify({generatedMidiBase64: base64}));
  const file = generatedMidiFile(restored.generatedMidiBase64, '曲谱');
  expect(file.name).toBe('曲谱.mid');
  expect(new Midi(await file.arrayBuffer()).toJSON()).toEqual(midi.toJSON());
});
