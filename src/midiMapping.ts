export type TrackCandidate = {
  name: string;
  instrument: string;
  program: number;
  notes: number;
};

export type PianoScoreNote = {id: string; beat: number; pitch: number; staff: number; duration?: number; partId?: string; grace?: boolean; tieStop?: boolean; tieStart?: boolean};
export type PianoMidiNote = {
  id: string;
  beat: number;
  time: number;
  duration: number;
  pitch: number;
  velocity: number;
  staff: number;
  partId?: string;
  /** Assigned only when track-to-staff evidence is unambiguous. */
  staffHint?: number;
  trackIndex?: number;
};

/** Collapse same-pitch MIDI events at effectively the same onset when the score has fewer matching noteheads. */
export function collapseDuplicatePianoOnsets(scoreNotes: PianoScoreNote[], midiNotes: PianoMidiNote[], beatTolerance = 0.005) {
  const sorted = [...midiNotes].sort((a, b) => (a.partId || '').localeCompare(b.partId || '') || (a.staffHint || 0) - (b.staffHint || 0) || a.pitch - b.pitch || a.beat - b.beat || a.time - b.time);
  const groups: PianoMidiNote[][] = [];
  for (const note of sorted) {
    const group = groups.at(-1);
    const first = group?.[0];
    if (first && first.partId === note.partId && first.staffHint === note.staffHint && first.pitch === note.pitch && Math.abs(first.beat - note.beat) <= beatTolerance) group!.push(note);
    else groups.push([note]);
  }

  const normalized: PianoMidiNote[] = [];
  let duplicates = 0;
  for (const group of groups) {
    if (group.length < 2) { normalized.push(...group); continue; }
    const beat = group.reduce((sum, note) => sum + note.beat, 0) / group.length;
    const targets = scoreNotes.filter(note => !note.tieStop && (!group[0].partId || note.partId === group[0].partId) && (!group[0].staffHint || note.staff === group[0].staffHint) && note.pitch === group[0].pitch && Math.abs(note.beat - beat) <= beatTolerance);
    if (!targets.length || targets.length >= group.length) { normalized.push(...group); continue; }

    const available = [...group];
    for (const target of targets) {
      let bestIndex = 0;
      let bestCost = Number.POSITIVE_INFINITY;
      available.forEach((note, index) => {
        const timingCost = Math.abs(note.beat - target.beat);
        const durationCost = target.duration === undefined ? 0 : Math.abs(note.duration - target.duration) * 0.01;
        const cost = timingCost + durationCost;
        if (cost < bestCost) { bestCost = cost; bestIndex = index; }
      });
      normalized.push(available.splice(bestIndex, 1)[0]);
    }
    duplicates += available.length;
  }
  return {notes: normalized.sort((a, b) => a.time - b.time || a.pitch - b.pitch), duplicates};
}

export function selectPianoTracks<T extends TrackCandidate>(tracks: T[]): T[] {
  const sounding = tracks.filter(track => track.notes > 0);
  const namedPiano = sounding.filter(track => /piano|keyboard/i.test(`${track.name} ${track.instrument}`));
  if (namedPiano.length) return namedPiano;
  return sounding.filter(track => track.program >= 0 && track.program <= 7);
}

/** Keep the original piano-only mode for an explicitly named solo piano score.
 * Vocal and other non-piano scores must not silently lose sounding tracks. */
export function selectScoreTracks<T extends TrackCandidate>(tracks: T[], partCount: number, pianoPartName?: string): T[] {
  return partCount === 1 && pianoPartName ? selectPianoTracks(tracks) : tracks.filter(track => track.notes > 0);
}

function onsetDelta(score: PianoScoreNote, midi: PianoMidiNote) {
  const nominal = Math.abs(score.beat - midi.beat);
  // MuseScore and similar exporters may place a grace note just before the written beat.
  return score.grace ? Math.min(nominal, Math.abs(score.beat - 0.25 - midi.beat)) : nominal;
}

/** Infer a track's staff only when its pitch/beat fingerprint strongly identifies
 * one unique staff. Never guess by track order or assume MIDI staff=1. */
export function inferStaffHints(scoreNotes: PianoScoreNote[], midiNotes: PianoMidiNote[]) {
  const groups = new Map<number, PianoMidiNote[]>();
  for (const midi of midiNotes) {
    if (midi.trackIndex === undefined) continue;
    const group = groups.get(midi.trackIndex) || [];
    group.push(midi);
    groups.set(midi.trackIndex, group);
  }
  const proposed = new Map<number, number>();
  const attacks = scoreNotes.filter(note => !note.tieStop);
  for (const [trackIndex, group] of groups) {
    const staffs = [...new Set(attacks.filter(note => !group[0].partId || note.partId === group[0].partId).map(note => note.staff))];
    if (staffs.length < 2) continue;
    const scores = staffs.map(staff => {
      const targets = attacks.filter(note => note.staff === staff);
      const used = new Set<string>();
      let matched = 0;
      for (const midi of group) {
        const target = targets.find(note => !used.has(note.id) && note.pitch === midi.pitch && onsetDelta(note, midi) <= .03);
        if (target) { used.add(target.id); matched++; }
      }
      return {staff, ratio: matched / Math.max(group.length, targets.length, 1)};
    }).sort((a, b) => b.ratio - a.ratio);
    if (scores[0].ratio >= .8 && scores[0].ratio - scores[1].ratio >= .10) proposed.set(trackIndex, scores[0].staff);
  }
  const counts = new Map<number, number>();
  for (const staff of proposed.values()) counts.set(staff, (counts.get(staff) || 0) + 1);
  return midiNotes.map(note => {
    const hint = note.trackIndex === undefined ? undefined : proposed.get(note.trackIndex);
    return hint !== undefined && counts.get(hint) === 1 ? {...note, staffHint: hint} : note;
  });
}

export function matchPianoNotes(
  scoreNotes: PianoScoreNote[],
  midiNotes: PianoMidiNote[],
  maxBeatDelta = 0.8,
) {
  const scoreByPitch = new Map<number, PianoScoreNote[]>();
  for (const note of [...scoreNotes].filter(note => !note.tieStop).sort((a, b) => a.beat - b.beat || a.staff - b.staff)) {
    const samePitch = scoreByPitch.get(note.pitch) || [];
    samePitch.push(note);
    scoreByPitch.set(note.pitch, samePitch);
  }
  const used = new Set<string>();
  const matchedMidi = new Map<string, PianoScoreNote>();
  const ordered = [...midiNotes].sort((a, b) => a.time - b.time || a.pitch - b.pitch);
  // Exact/near-exact matches get first refusal, before any loose fallback
  // can steal a nearby written note with the same pitch.
  for (const tolerance of [Math.min(.12, maxBeatDelta), maxBeatDelta]) {
    for (const midi of ordered) {
      if (matchedMidi.has(midi.id)) continue;
      let best: PianoScoreNote | undefined;
      let bestDelta = Number.POSITIVE_INFINITY;
      for (const candidate of scoreByPitch.get(midi.pitch) || []) {
        if (midi.partId && candidate.partId && midi.partId !== candidate.partId) continue;
        if (midi.staffHint !== undefined && midi.staffHint !== candidate.staff) continue;
        if (used.has(candidate.id)) continue;
        const delta = onsetDelta(candidate, midi);
        if (delta < bestDelta) { best = candidate; bestDelta = delta; }
      }
      if (!best || bestDelta > tolerance) continue;
      used.add(best.id);
      matchedMidi.set(midi.id, best);
    }
  }
  const matches = ordered.flatMap(midi => {
    const score = matchedMidi.get(midi.id);
    return score ? [{score, midi}] : [];
  });
  return {matches, unmatched: ordered.length - matches.length};
}

/** A coalesced unison can share timing across staves in the same part.
 * It is a visual alias only; it must not create a second audio attack.
 * Do not use this to mask missing tracks in independent parts. */
export function missingUnisonLandings<T extends PianoScoreNote>(scoreNotes: T[], matches: Array<{score: PianoScoreNote; midi: PianoMidiNote}>) {
  const used = new Set(matches.map(pair => pair.score.id));
  return scoreNotes.filter(note => !used.has(note.id) && !note.grace && !note.tieStop).flatMap(score => {
    const same = matches.find(pair => !pair.score.grace && pair.score.partId === score.partId &&
      pair.score.staff !== score.staff && pair.score.pitch === score.pitch &&
      Math.abs(pair.score.beat - score.beat) < .005 && Math.abs(pair.midi.beat - score.beat) < .12);
    return same ? [{score, midi: same.midi}] : [];
  });
}
