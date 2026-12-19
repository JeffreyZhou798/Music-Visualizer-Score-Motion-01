import {unzipSync, strFromU8} from 'fflate';
import {Midi} from '@tonejs/midi';
import {collapseDuplicatePianoOnsets, inferStaffHints, matchPianoNotes, missingUnisonLandings, selectScoreTracks} from './midiMapping';
import type {PianoMidiNote, PianoScoreNote} from './midiMapping';
import type {Activation, ScoreProject} from './types';
import {beamLevel, planMissingBeams} from './scoreBeaming';
import type {BeamNote} from './scoreBeaming';
import {alignChineseLyrics, CHINESE_LYRIC_OPTIONS, prepareChineseLyrics} from './scoreLyrics';
import {scorePlaybackEvents} from './scorePlayback';

type ScoreNote = PianoScoreNote & {duration: number};
type Geometry = {x: number; y: number; system: number};

const childText = (parent: Element, name: string) => parent.querySelector(`:scope > ${name}`)?.textContent?.trim() ?? '';
const parseXml = (text: string) => {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('MusicXML 格式无效或文件损坏。');
  return doc;
};

async function readScore(file: File) {
  if (!file.name.toLowerCase().endsWith('.mxl')) return await file.text();
  const files = unzipSync(new Uint8Array(await file.arrayBuffer()));
  const container = files['META-INF/container.xml'];
  if (!container) throw new Error('MXL 缺少 META-INF/container.xml。');
  const path = parseXml(strFromU8(container)).querySelector('rootfile')?.getAttribute('full-path');
  if (!path || !files[path]) throw new Error('MXL 内找不到 MusicXML 主文件。');
  return strFromU8(files[path]);
}

function identifyNotes(xml: string) {
  const doc = parseXml(xml);
  const parts = [...doc.querySelectorAll('score-partwise > part')];
  if (!parts.length) throw new Error('当前版本支持 partwise MusicXML 曲谱。');
  const entries = [...doc.querySelectorAll('score-partwise > part-list > score-part')];
  const partNames = new Map(entries.map(part => {
    const names = [childText(part, 'part-name'), ...[...part.querySelectorAll('score-instrument > instrument-name')].map(node => node.textContent?.trim() || '')];
    return [part.getAttribute('id') || '', names.filter(Boolean).join(' ')] as const;
  }));
  const notes: ScoreNote[] = [];
  const staffLabels: string[] = [];
  const bassStaffs: number[] = [];
  const partChannels = entries.map(entry => ({
    id: entry.getAttribute('id') || '', name: childText(entry, 'part-name'),
    channels: [...entry.querySelectorAll('midi-instrument > midi-channel')].map(node => Number(node.textContent) - 1),
  }));
  let counter = 0;
  let staffOffset = 0;
  let pianoPartName: string | undefined;
  for (const part of parts) {
    const partId = part.getAttribute('id') || '';
    const name = partNames.get(partId) || partId;
    const piano = /\b(?:grand\s*)?piano\b|\bkeyboard\b|钢琴|电钢琴|电子琴|键盘|鍵盤|ピアノ/i.test(name);
    if (piano) pianoPartName = name;
    const count = Math.max(1,
      ...[...part.querySelectorAll('attributes > staves, note > staff')].map(node => Number(node.textContent) || 1));
    for (let local = 1; local <= count; local++) {
      staffLabels.push(piano && count === 2 ? (local === 1 ? '钢琴右手' : '钢琴左手')
        : /voice|vocal|melody|旋律|人声/i.test(name) ? '旋律' : `${partChannels.find(p => p.id === partId)?.name || partId}${count > 1 ? ` ${local}` : ''}`);
      const clef = [...part.querySelectorAll('attributes > clef')].find(node => Number(node.getAttribute('number') || 1) === local);
      if (childText(clef || part, 'sign') === 'F') bassStaffs.push(staffOffset + local);
    }
    let measureStart = 0;
    let divisions = 1;
    let beats = '4', beatType = 4;
    for (const measure of part.querySelectorAll(':scope > measure')) {
      const beamNotes: BeamNote[] = [];
      const beamElements = new Map<string, Element>();
      let cursor = 0;
      let end = 0;
      let previous = 0;
      for (const element of [...measure.children]) {
        if (element.tagName === 'attributes') {
          divisions = Number(childText(element, 'divisions')) || divisions;
          const time = element.querySelector(':scope > time');
          if (time) {
            beats = childText(time, 'beats');
            beatType = Number(childText(time, 'beat-type'));
            // Separate meters on different staves need explicit source beaming.
            if (element.querySelectorAll(':scope > time').length > 1 || time.hasAttribute('number')) beats = '';
          }
        }
        if (element.tagName === 'backup') cursor -= Number(childText(element, 'duration')) / divisions;
        if (element.tagName === 'forward') cursor += Number(childText(element, 'duration')) / divisions;
        if (element.tagName !== 'note') continue;
        const duration = (Number(childText(element, 'duration')) || 0) / divisions;
        const chord = !!element.querySelector(':scope > chord');
        const onset = chord ? previous : cursor;
        const pitchElement = element.querySelector(':scope > pitch');
        const staff = staffOffset + Math.max(1, Number(childText(element, 'staff')) || 1);
        const id = `score-note-${++counter}`;
        element.setAttribute('id', id);
        beamElements.set(id, element);
        beamNotes.push({id, onset, duration, level: beamLevel(childText(element, 'type')),
          voice: childText(element, 'voice') || '1', staff,
          blocked: !pitchElement || !!element.querySelector(':scope > grace, :scope > cue, :scope > time-modification'),
          explicit: !!element.querySelector(':scope > beam'), chord});
        if (pitchElement) {
          const step = childText(pitchElement, 'step');
          const semitone: Record<string, number> = {C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11};
          const pitch = (Number(childText(pitchElement, 'octave')) + 1) * 12 + semitone[step] + (Number(childText(pitchElement, 'alter')) || 0);
          if (Number.isFinite(pitch)) notes.push({id, beat: measureStart + onset, pitch, staff, duration, partId,
            grace: !!element.querySelector(':scope > grace'), tieStop: !!element.querySelector(':scope > tie[type="stop"]'),
            tieStart: !!element.querySelector(':scope > tie[type="start"]')});
        }
        if (!chord) { previous = cursor; cursor += duration; }
        end = Math.max(end, cursor);
      }
      if (measure.getAttribute('implicit') !== 'yes') {
        for (const mark of planMissingBeams(beamNotes, beats, beatType)) {
          const note = beamElements.get(mark.id)!;
          const beam = doc.createElementNS(note.namespaceURI, 'beam');
          beam.setAttribute('number', String(mark.number));
          beam.textContent = mark.value;
          // MusicXML places beams before notations and lyrics.
          note.insertBefore(beam, note.querySelector(':scope > notations, :scope > lyric, :scope > play, :scope > listen'));
        }
      }
      measureStart += end;
    }
    staffOffset += count;
  }
  if (!notes.length) throw new Error('曲谱里没有可识别的音符。');
  const tempo = Number(doc.querySelector('sound[tempo]')?.getAttribute('tempo')) || 120;
  return {xml: new XMLSerializer().serializeToString(doc), notes, tempo, partCount: parts.length,
    pianoPartName, staffLabels, bassStaffs, partChannels};
}

async function engrave(xml: string, generatePlayback: boolean) {
  const {default: createModule} = await import('verovio/wasm');
  const {VerovioToolkit} = await import('verovio/esm');
  const toolkit = new VerovioToolkit(await createModule());
  toolkit.resetXmlIdSeed(1);
  const source = parseXml(xml);
  const chineseLyrics = prepareChineseLyrics(source);
  const parts = [...source.querySelectorAll('score-partwise > part')];
  const measures = source.querySelectorAll('score-partwise > part > measure').length;
  const voices = new Set([...source.querySelectorAll('score-partwise > part > measure > note > voice')].map(node => node.textContent?.trim()).filter(Boolean));
  const staffCounts = [...source.querySelectorAll('score-partwise > part > measure > attributes > staves')]
    .map(node => Number(node.textContent) || 1);
  const noteStaffs = [...source.querySelectorAll('score-partwise > part > measure > note > staff')]
    .map(node => Number(node.textContent) || 1);
  const staffCount = Math.max(1, ...staffCounts, ...noteStaffs);
  const compactSingleLine = parts.length === 1 && measures <= 12 && voices.size <= 1 && staffCount === 1;
  const layoutOptions = {scale: 40, pageWidth: 2800, pageHeight: 3600, breaks: compactSingleLine ? 'none' : 'auto', adjustPageHeight: true, header: 'none', footer: 'none', svgViewBox: true,
    spacingStaff: chineseLyrics ? CHINESE_LYRIC_OPTIONS.spacingStaff : 12, spacingSystem: 4,
    ...(chineseLyrics ? CHINESE_LYRIC_OPTIONS : {})};
  const displayXml = new XMLSerializer().serializeToString(source);
  for (let attempt = 0; attempt < 3; attempt++) {
    toolkit.resetXmlIdSeed(1);
    toolkit.setOptions(layoutOptions);
    if (!toolkit.loadData(displayXml)) throw new Error('Verovio 无法排版这份 MusicXML。');
    const pages: string[] = [];
    if (toolkit.getPageCount() > 24) throw new Error('这版预览最多支持 24 页曲谱，请先选取较短片段。');
    const limit = toolkit.getPageCount();
    let maxWidth = 0, height = 0, extraStaff = 0, extraSystem = 0;
    for (let i = 1; i <= limit; i++) {
      const page = parseXml(toolkit.renderToSVG(i));
      const root = page.documentElement;
      const box = root.getAttribute('viewBox')?.split(/\s+/).map(Number);
      if (!box || box.length !== 4) throw new Error('Verovio SVG 缺少 viewBox。');
      const width = box[2];
      let pageHeight = box[3];
      root.setAttribute('x', '0');
      root.setAttribute('y', String(height));
      root.setAttribute('width', String(width));
      root.setAttribute('height', String(pageHeight));
      if (chineseLyrics) {
        const clearance = await alignChineseLyrics(root as unknown as SVGSVGElement);
        extraStaff = Math.max(extraStaff, clearance.extraStaff);
        extraSystem = Math.max(extraSystem, clearance.extraSystem);
        pageHeight = Math.max(pageHeight, clearance.bottom - box[1] + 8);
        root.setAttribute('viewBox', `${box[0]} ${box[1]} ${width} ${pageHeight}`);
        root.setAttribute('height', String(pageHeight));
      }
      maxWidth = Math.max(maxWidth, width);
      pages.push(new XMLSerializer().serializeToString(root));
      height += pageHeight + 60;
    }
    // Re-engrave staves and barlines together when the measured text needs
    // more space. Moving text alone must not crowd the following staff.
    if ((extraStaff || extraSystem) && attempt < 2) {
      layoutOptions.spacingStaff += extraStaff;
      layoutOptions.spacingSystem += extraSystem;
      continue;
    }
    if (!pages.length) throw new Error('排版后没有可显示的谱面。');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${maxWidth} ${height}" width="${maxWidth}" height="${height}"><rect width="${maxWidth}" height="${height}" fill="#d9d4cb"/>${pages.join('')}</svg>`;
    const playback = generatePlayback ? {midi: toolkit.renderToMIDI(),
      timemap: toolkit.renderToTimemap(), expansion: toolkit.renderToExpansionMap()} : undefined;
    return {svg, width: maxWidth, height, pageCount: toolkit.getPageCount(), playback};
  }
  throw new Error('无法完成歌词排版。');
}

function measureGeometry(svg: string) {
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-30000px;top:0;width:1600px;pointer-events:none;visibility:hidden';
  host.innerHTML = svg;
  document.body.append(host);
  try {
    const root = host.querySelector('svg')!;
    const inverse = root.getScreenCTM()?.inverse();
    if (!inverse) throw new Error('浏览器无法测量曲谱坐标。');
    const geometry = new Map<string, Geometry>();
    for (const group of host.querySelectorAll<SVGGElement>('g.note')) {
      const head = group.querySelector<SVGGraphicsElement>('.notehead');
      if (!head) continue;
      const box = head.getBBox();
      const matrix = head.getScreenCTM();
      if (!matrix) continue;
      const point = new DOMPoint(box.x + box.width / 2, box.y + box.height / 2).matrixTransform(inverse.multiply(matrix));
      const system = [...root.querySelectorAll('.system')].findIndex(node => node.contains(group));
      geometry.set(group.id, {x: point.x, y: point.y, system: Math.max(0, system)});
    }
    return geometry;
  } finally { host.remove(); }
}

export async function processFiles(scoreFile: File, midiFile: File | null, onStep: (s: string) => void | Promise<void>): Promise<ScoreProject> {
  await onStep('解析 MXL / MusicXML');
  const identified = identifyNotes(await readScore(scoreFile));
  await onStep('Verovio 排版真实谱面');
  const engraved = await engrave(identified.xml, !midiFile);
  await onStep('测量真实符头坐标');
  const geometry = measureGeometry(engraved.svg);
  if (!geometry.size) throw new Error('谱面已生成，但没有测到符头坐标。');
  await onStep(midiFile ? '读取 MIDI 并匹配音符' : '生成曲谱演奏并匹配音符');
  const generated = engraved.playback;
  const midi = new Midi(midiFile ? await midiFile.arrayBuffer()
    : Uint8Array.from(atob(generated!.midi), character => character.charCodeAt(0)).buffer);
  const candidates = midi.tracks.map((track, trackIndex) => ({
    name: track.name.replace(/\0/g, '').trim(), instrument: track.instrument.name,
    program: track.instrument.number, notes: track.notes.length, track, trackIndex,
  }));
  const pianoTracks = generated ? candidates.filter(candidate => candidate.notes > 0)
    : selectScoreTracks(candidates, identified.partCount, identified.pianoPartName);
  if (!pianoTracks.length) throw new Error('MIDI 中没有与曲谱对应的可播放音轨。');
  const midiNotes: PianoMidiNote[] = pianoTracks.flatMap(({track, trackIndex, name}) => track.notes.map((note, noteIndex) => ({
    id: `midi-${trackIndex}-${noteIndex}`, time: note.time, duration: note.duration,
    beat: note.ticks / midi.header.ppq, pitch: note.midi, velocity: Math.round(note.velocity * 127),
    staff: 1, trackIndex, trackName: name,
    partId: (() => {
      const byChannel = identified.partChannels.filter(part => part.channels.includes(track.channel));
      if (byChannel.length === 1) return byChannel[0].id;
      const byName = identified.partChannels.filter(part => part.name && name.toLowerCase().includes(part.name.toLowerCase()));
      return byName.length === 1 ? byName[0].id : undefined;
    })(),
  })));
  identified.notes.sort((a, b) => a.beat - b.beat || a.pitch - b.pitch);
  const normalizedMidi = generated ? {notes: midiNotes, duplicates: 0}
    : collapseDuplicatePianoOnsets(identified.notes, inferStaffHints(identified.notes, midiNotes));
  const mapping = generated ? {matches: [], unmatched: 0}
    : matchPianoNotes(identified.notes, normalizedMidi.notes, 0.8);
  const events: Activation[] = [];
  let unmatched = mapping.unmatched;
  if (generated) {
    events.push(...scorePlaybackEvents(identified.notes, geometry, generated.timemap, generated.expansion));
    unmatched = 0;
  } else {
    for (const {score: target, midi: midiNote} of mapping.matches) {
      const position = geometry.get(target.id);
      if (!position) { unmatched++; continue; }
      events.push({eventId: midiNote.id, scoreId: target.id, time: midiNote.time, duration: midiNote.duration,
        pitch: midiNote.pitch, velocity: midiNote.velocity, staff: target.staff, x: position.x, y: position.y,
        system: position.system, kind: 'attack'});
    }
    // Coalesced same-part unisons and written tie continuations receive their own
    // visual landings, without duplicating MIDI audio attacks.
    const secondsAt = (beat: number) => midi.header.ticksToSeconds(Math.round(beat * midi.header.ppq));
    const mappedByScore = new Map(events.map(event => [event.scoreId, event]));
    for (const {score: target, midi: midiNote} of missingUnisonLandings(identified.notes, mapping.matches)) {
      const position = geometry.get(target.id);
      if (!position) continue;
      const duration = Math.max(0, secondsAt(target.beat + target.duration) - secondsAt(target.beat));
      const event: Activation = {eventId: `visual-${target.id}`, scoreId: target.id, time: midiNote.time,
        duration, pitch: target.pitch, velocity: midiNote.velocity, staff: target.staff, x: position.x, y: position.y,
        system: position.system, kind: 'attack', visualOnly: true};
      events.push(event);
      mappedByScore.set(target.id, event);
    }
    const activeTies = new Map<string, {score: ScoreNote; event: Activation}>();
    for (const target of identified.notes) {
      if (target.grace) continue;
      const key = `${target.partId}:${target.staff}:${target.pitch}`;
      if (target.tieStop) {
        const previous = activeTies.get(key);
        const position = geometry.get(target.id);
        if (previous && position) {
          const time = previous.event.time + secondsAt(target.beat) - secondsAt(previous.score.beat);
          const duration = Math.max(0, secondsAt(target.beat + target.duration) - secondsAt(target.beat));
          const event: Activation = {eventId: `visual-${target.id}`, scoreId: target.id, time, duration,
            pitch: target.pitch, velocity: previous.event.velocity, staff: target.staff, x: position.x, y: position.y,
            system: position.system, kind: 'sustain', visualOnly: true};
          events.push(event);
          mappedByScore.set(target.id, event);
        }
        if (!target.tieStart) activeTies.delete(key);
      } else if (target.tieStart) {
        const event = mappedByScore.get(target.id);
        if (event) activeTies.set(key, {score: target, event});
      }
    }
  }
  events.sort((a, b) => a.time - b.time || a.staff - b.staff);
  const scoreCount = identified.notes.length;
  const scoreMatchedCount = new Set(events.map(event => event.scoreId)).size;
  const staffCoverage = identified.staffLabels.map((label, index) => {
    const staff = index + 1;
    return {staff, label, total: identified.notes.filter(note => note.staff === staff).length,
      matched: new Set(events.filter(event => event.staff === staff).map(event => event.scoreId)).size};
  });
  if (!events.length) throw new Error('MIDI 与曲谱没有匹配的符头。请确认两者是同一版本，且音高与拍位一致。');
  // Crop the large engraving page around the actual note geometry. Keep a
  // generous left margin for clefs/key signatures and vertical staff context.
  const positions = [...geometry.values()];
  const left = Math.max(0, Math.floor(Math.min(...positions.map(p => p.x)) - 170));
  const top = Math.max(0, Math.floor(Math.min(...positions.map(p => p.y)) - 125));
  const right = Math.min(engraved.width, Math.ceil(Math.max(...positions.map(p => p.x)) + 115));
  const bottom = Math.min(engraved.height, Math.ceil(Math.max(...positions.map(p => p.y)) + 120));
  const width = Math.max(1, right - left);
  const height = Math.max(1, bottom - top);
  const cropped = parseXml(engraved.svg);
  cropped.documentElement.setAttribute('viewBox', `${left} ${top} ${width} ${height}`);
  cropped.documentElement.setAttribute('width', String(width));
  cropped.documentElement.setAttribute('height', String(height));
  for (const event of events) { event.x -= left; event.y -= top; }
  const title = parseXml(identified.xml).querySelector('work-title, movement-title')?.textContent?.trim() || scoreFile.name.replace(/\.(mxl|musicxml|xml)$/i, '');
  return {title, subtitle: `${identified.staffLabels.length} 行完整谱面 · 全声部同步播放`, svg: new XMLSerializer().serializeToString(cropped.documentElement), width, height,
    duration: Math.max(midi.duration, ...events.map(event => event.time + event.duration), 1), events, midiCount: normalizedMidi.notes.length,
    scoreCount, scoreMatchedCount, staffCoverage,
    unmatched, pageCount: engraved.pageCount, sample: false, partCount: identified.partCount,
    pianoPartName: identified.pianoPartName, pianoTrackNames: pianoTracks.map(track => track.name || track.instrument),
    pianoMatchedCount: events.filter(event => !event.visualOnly).length, midiTrackCount: midi.tracks.length, duplicateMidiCount: normalizedMidi.duplicates,
    soundingTrackCount: midi.tracks.filter(track => track.notes.length > 0).length,
    staffLabels: identified.staffLabels, bassStaffs: identified.bassStaffs,
    ...(generated ? {generatedMidiBase64: generated.midi} : {})};
}
