import {beforeAll, expect, it} from 'vitest';
import createModule from 'verovio/wasm';
import {VerovioToolkit} from 'verovio/esm';
import {Midi} from '@tonejs/midi';
import {centeredLyricX, CHINESE_LYRIC_OPTIONS, cleanLyricPadding, hasChineseText, paddedLyricText, planLyricClearance} from './scoreLyrics';

it('moves a whole verse block below low notes and slurs with half a character of clearance', () => {
  const row = {system: 0, musicTop: 0, musicBottom: 100, lyricTop: 98, lyricBottom: 150, fontHeight: 20};
  const plan = planLyricClearance([row]);
  expect(plan.shifts).toEqual([12]);
  expect(row.lyricTop + plan.shifts[0] - row.musicBottom).toBe(10);
  expect(row.lyricBottom + plan.shifts[0] - (row.lyricTop + plan.shifts[0])).toBe(52);
  expect(plan.extraStaff).toBe(0);
});

it('requests staff or system space when moved lyrics would crowd the next music', () => {
  const row = {system: 0, musicTop: 0, musicBottom: 100, lyricTop: 98, lyricBottom: 150, fontHeight: 20};
  const next = {system: 0, musicTop: 160, musicBottom: 200, fontHeight: 0};
  expect(planLyricClearance([row, next])).toEqual({shifts: [12, 0], extraStaff: 5, extraSystem: 0});
  expect(planLyricClearance([row, {...next, system: 1}])).toEqual({shifts: [12, 0], extraStaff: 0, extraSystem: 5});
});

it('keeps clear lyrics and lyric-free staves in place', () => {
  expect(planLyricClearance([
    {system: 0, musicTop: 0, musicBottom: 100, lyricTop: 115, lyricBottom: 135, fontHeight: 20},
    {system: 1, musicTop: 160, musicBottom: 200, fontHeight: 0},
  ])).toEqual({shifts: [0, 0], extraStaff: 0, extraSystem: 0});
});

it('recognizes Chinese lyrics while leaving unrelated Latin text unclassified', () => {
  expect(hasChineseText('河！')).toBe(true);
  expect(hasChineseText('(的)')).toBe(true);
  expect(hasChineseText('Crescendo')).toBe(false);
});

it('reserves engraving space without changing visible syllables or adding cumulative padding', () => {
  for (const text of ['河！', '在', '(的)', '山上']) {
    expect(cleanLyricPadding(paddedLyricText(text))).toBe(text);
    expect(paddedLyricText(paddedLyricText(text))).toBe(paddedLyricText(text));
  }
});

it('centers narrow characters and longer punctuated syllables on the same note anchor', () => {
  for (const box of [{x: 30, width: 300}, {x: -80, width: 700}]) {
    const oldX = 40, anchor = 250;
    const x = centeredLyricX(oldX, box, anchor);
    expect(box.x + (x - oldX) + box.width / 2).toBe(anchor);
  }
});

let toolkit: InstanceType<typeof VerovioToolkit>;
beforeAll(async () => { toolkit = new VerovioToolkit(await createModule()); });

it('gives Chinese syllables more room while preserving notes, verse rows and MIDI playback', () => {
  const words = ['山', '(的)', '河！', '岸', '花', '(的)', '树', '上'];
  const render = (prepared: boolean) => {
    toolkit.resetOptions(); toolkit.resetXmlIdSeed(1);
    toolkit.setOptions({breaks: 'none', header: 'none', footer: 'none', ...(prepared ? CHINESE_LYRIC_OPTIONS : {})});
    const notes = words.map((word, i) => `<note id="n${i}"><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>eighth</type>${[1, 2].map(verse => `<lyric number="${verse}"><syllabic>single</syllabic><text>${prepared ? paddedLyricText(word) : word}</text></lyric>`).join('')}</note>`).join('');
    expect(toolkit.loadData(`<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${notes}</measure></part></score-partwise>`)).toBeTruthy();
    return {svg: toolkit.renderToSVG(1), midi: toolkit.renderToMIDI()};
  };
  const before = render(false), after = render(true);
  const headX = (svg: string, id: number) => {
    const start = svg.indexOf(`id="n${id}"`);
    return Number(svg.slice(start).match(/class="notehead">[\s\S]*?translate\(([-\d.]+)/)?.[1]);
  };
  expect(headX(after.svg, 1) - headX(after.svg, 0)).toBeGreaterThan(headX(before.svg, 1) - headX(before.svg, 0));
  expect(after.svg.match(/class="notehead"/g)).toHaveLength(words.length);
  expect(after.svg.match(/class="verse"/g)).toHaveLength(words.length * 2);
  // Verovio includes the padded words in MIDI lyric metadata; compare the
  // sounding events rather than that engraving-only metadata.
  expect(new Midi(Buffer.from(after.midi, 'base64')).toJSON()).toEqual(new Midi(Buffer.from(before.midi, 'base64')).toJSON());
});
