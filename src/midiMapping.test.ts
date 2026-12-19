import {describe, expect, it} from 'vitest';
import {collapseDuplicatePianoOnsets, inferStaffHints, matchPianoNotes, missingUnisonLandings, selectPianoTracks, selectScoreTracks} from './midiMapping';

describe('piano track detection', () => {
  it('selects both grand piano hands and excludes every ensemble instrument', () => {
    const tracks = [
      {name: 'Flute', instrument: 'flute', program: 73, notes: 334},
      {name: 'Grand Piano', instrument: 'acoustic grand piano', program: 0, notes: 593},
      {name: 'Grand Piano', instrument: 'acoustic grand piano', program: 0, notes: 442},
      {name: 'Glockenspiel', instrument: 'glockenspiel', program: 9, notes: 30},
    ];
    expect(selectPianoTracks(tracks).map(track => track.notes)).toEqual([593, 442]);
  });
});

describe('piano score mapping', () => {
  it('keeps melody and accompaniment on their own staves when they play the same pitch together', () => {
    const score = [
      {id: 'melody', beat: 0, pitch: 65, staff: 1, partId: 'Voice'},
      {id: 'right', beat: 0, pitch: 65, staff: 2, partId: 'Piano'},
    ];
    const midi = [
      {id: 'piano', beat: 0, time: 0, duration: .5, pitch: 65, velocity: 80, staff: 1, partId: 'Piano'},
      {id: 'voice', beat: 0, time: 0, duration: .5, pitch: 65, velocity: 90, staff: 1, partId: 'Voice'},
    ];
    const normalized = collapseDuplicatePianoOnsets(score, midi);
    expect(normalized.duplicates).toBe(0);
    const mapped = matchPianoNotes(score, normalized.notes);
    expect(mapped.matches.map(pair => [pair.midi.id, pair.score.id])).toEqual([['piano', 'right'], ['voice', 'melody']]);
    expect(mapped.unmatched).toBe(0);
  });

  it('does not borrow a matching pitch from a different instrument when its own score note is absent', () => {
    const result = matchPianoNotes(
      [{id: 'right', beat: 0, pitch: 65, staff: 2, partId: 'Piano'}],
      [{id: 'melody', beat: 0, time: 0, duration: .5, pitch: 65, velocity: 90, staff: 1, partId: 'Voice'}],
    );
    expect(result.matches).toHaveLength(0);
    expect(result.unmatched).toBe(1);
  });
  it('pairs repeated pitches by beat and does not reuse a score note', () => {
    const score = [
      {id: 's1', beat: 0, pitch: 60, staff: 1 as const},
      {id: 's2', beat: 1, pitch: 60, staff: 1 as const},
    ];
    const midi = [
      {id: 'm1', beat: 0.02, time: 0, duration: 0.4, pitch: 60, velocity: 90, staff: 1 as const},
      {id: 'm2', beat: 1.03, time: 0.8, duration: 0.4, pitch: 60, velocity: 90, staff: 1 as const},
    ];
    const result = matchPianoNotes(score, midi);
    expect(result.matches.map(match => [match.score.id, match.midi.id])).toEqual([['s1', 'm1'], ['s2', 'm2']]);
    expect(result.unmatched).toBe(0);
  });

  it('counts far beat mismatches rather than inventing a landing point', () => {
    const result = matchPianoNotes(
      [{id: 's1', beat: 8, pitch: 60, staff: 1}],
      [{id: 'm1', beat: 1, time: 0, duration: 0.4, pitch: 60, velocity: 90, staff: 1}],
      0.8,
    );
    expect(result.matches).toHaveLength(0);
    expect(result.unmatched).toBe(1);
  });

  it('maps simultaneous octave doublings to distinct score notes', () => {
    const result = matchPianoNotes(
      [
        {id: 'low', beat: 2, pitch: 48, staff: 2},
        {id: 'high', beat: 2, pitch: 60, staff: 1},
      ],
      [
        {id: 'm-low', beat: 2, time: 1, duration: 0.5, pitch: 48, velocity: 70, staff: 2},
        {id: 'm-high', beat: 2, time: 1, duration: 0.5, pitch: 60, velocity: 85, staff: 1},
      ],
    );
    expect(result.matches.map(match => match.score.id)).toEqual(['low', 'high']);
  });
});

describe('Butterfly Song vocal duet regression', () => {
  const rows = [
    '0:64 2:64 4:68 6:64 8:66 12:66 14:66 16:71 18:68 20:66g 20:64 24:66 26:66 28:71 30:68 32:66 34:66 36:68 38:68 40:71 42:68 44:68g 44:64 52:64t 56:66 58:66 60:71g 60:68 72:66 80:64 96:64 98:64 100:64 104:66 106:66 108:71g 108:68 112:64 114:64 116:66g 116:64 120:64 122:66 124:71 126:68 128:71g 128:68 136:66 144:64 146:64 148:64 160:64 162:64 164:64 166:66 168:68 170:68 172:71g 172:68 176:66 178:66 180:68 184:64 186:64 188:66 192:66 194:68 196:66g 196:64 200:68 202:68 204:71 206:71 208:68 210:68 212:68 214:64 216:66 219:68 220:64 224:66 228:68 230:68 232:71g 232:68 244:68t 252:66 256:64',
    '0:64 2:64 4:68 6:66 8:64 12:64 14:64 16:68 18:66 20:68g 20:66 24:66 26:66 28:71 30:68 32:64 34:64 36:68 38:66 40:71 42:68 44:68g 44:64 52:64t 56:66 58:64 60:68g 60:66 72:64 80:64t 96:64 98:64 100:64 104:68 106:64 108:68g 108:66 112:64 114:64 116:66g 116:64 120:64 122:64 124:68 126:66 128:68g 128:66 136:64 144:66 146:64 148:64 160:64 162:64 164:66 166:64 168:64 170:64 172:68g 172:66 176:68 178:64 180:66 184:64 186:64 188:66 192:64 194:64 196:66 200:66 202:64 204:68 206:68 208:66 210:68 212:68 214:64 216:66 219:68 220:64 224:64 228:66 230:66 232:71g 232:68 244:66 252:66 256:64',
  ];
  const score = rows.flatMap((row, i) => row.split(' ').map((token, j) => {
    const [beat, pitch] = token.split(':');
    return {id: `s-${i}-${j}`, beat: Number(beat) / 4, pitch: parseInt(pitch, 10), staff: i + 1,
      partId: 'P1', grace: pitch.endsWith('g'), tieStop: pitch.endsWith('t')};
  }));
  const midi = score.filter(note => !note.tieStop).map(note => {
    const beat = note.beat - (note.grace ? .25 : 0);
    return {id: `m-${note.id}`, beat, time: beat * 60 / 140, duration: .2,
      pitch: note.pitch, velocity: 80, staff: 1, partId: 'P1', trackIndex: note.staff - 1};
  });
  it('does not discard the vocal track merely because a second track defaults to piano', () => {
    const tracks = [
      {name: 'Duet', instrument: 'choir aahs', program: 52, notes: 86},
      {name: 'Duet', instrument: 'acoustic grand piano', program: 0, notes: 85},
    ];
    expect(selectScoreTracks(tracks, 1)).toHaveLength(2);
    expect(selectScoreTracks(tracks, 1, 'Grand Piano')).toEqual([tracks[1]]);
  });
  it('maps all 171 actual attack pitches and beat positions to the correct staff, including grace notes', () => {
    // Reverse track order to ensure identity is inferred, not assumed.
    const hinted = inferStaffHints(score, [...midi].reverse());
    expect(hinted.filter(note => note.staffHint === 1)).toHaveLength(86);
    expect(hinted.filter(note => note.staffHint === 2)).toHaveLength(85);
    const normalized = collapseDuplicatePianoOnsets(score, hinted);
    const mapped = matchPianoNotes(score, normalized.notes);
    expect(mapped.unmatched).toBe(0);
    expect(mapped.matches).toHaveLength(171);
    expect(mapped.matches.every(pair => pair.midi.id === `m-${pair.score.id}`)).toBe(true);
  });
  it('preserves two visual landings for a same-part unison with only one MIDI attack', () => {
    const targets = [{id: 'a', pitch: 64, beat: 0, staff: 1, partId: 'P1'}, {id: 'b', pitch: 64, beat: 0, staff: 2, partId: 'P1'}];
    const attack = {id: 'm', pitch: 64, beat: 0, time: 0, duration: .2, velocity: 80, staff: 1, partId: 'P1'};
    const mapping = matchPianoNotes(targets, [attack]);
    expect(missingUnisonLandings(targets, mapping.matches).map(pair => pair.score.id)).toEqual(['b']);
    expect(missingUnisonLandings([targets[0], {...targets[1], partId: 'P2'}], mapping.matches)).toHaveLength(0);
  });
});
