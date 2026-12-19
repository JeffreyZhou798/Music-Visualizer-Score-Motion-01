export type BeamNote = {
  id: string; onset: number; duration: number; level: number; voice: string; staff: number;
  blocked?: boolean; explicit?: boolean; chord?: boolean;
};
export type BeamMark = {id: string; number: number; value: 'begin' | 'continue' | 'end' | 'forward hook' | 'backward hook'};

export const beamLevel = (type: string) => Math.max(0, ['eighth', '16th', '32nd', '64th', '128th', '256th'].indexOf(type) + 1);

/** Quarter-note units. Ambiguous irregular meters keep their source engraving. */
export function beamBeatGroups(beats: string, beatType: number): number[] {
  const counts = beats.split('+').map(Number);
  if (!Number.isFinite(beatType) || beatType <= 0 || counts.some(n => !Number.isInteger(n) || n <= 0 || n > 64)) return [];
  const unit = 4 / beatType;
  if (counts.length > 1) return counts.map(n => n * unit);
  const count = counts[0];
  if (beatType >= 8 && count >= 3) {
    if (count % 3 !== 0) return [];
    return Array.from({length: count / 3}, () => 3 * unit);
  }
  return Array.from({length: count}, () => unit);
}

/** Infer beams only for unmarked, unambiguous monophonic lanes within one measure. */
export function planMissingBeams(notes: BeamNote[], beats: string, beatType: number): BeamMark[] {
  const groups = beamBeatGroups(beats, beatType);
  if (!groups.length) return [];
  const ends: number[] = [];
  groups.reduce((sum, value) => { ends.push(sum + value); return sum + value; }, 0);
  const marks: BeamMark[] = [];
  const lanes = new Map<string, BeamNote[]>();
  for (const note of notes) {
    const key = `${note.staff}:${note.voice}`;
    const lane = lanes.get(key) ?? [];
    lane.push(note); lanes.set(key, lane);
  }
  const emit = (run: BeamNote[]) => {
    if (run.length < 2) return;
    for (let level = 1; level <= Math.max(...run.map(n => n.level)); level++) {
      for (let i = 0; i < run.length; i++) {
        if (run[i].level < level) continue;
        const before = i > 0 && run[i - 1].level >= level;
        const after = i + 1 < run.length && run[i + 1].level >= level;
        const value = before ? (after ? 'continue' : 'end') : after ? 'begin' : i === run.length - 1 ? 'backward hook' : 'forward hook';
        marks.push({id: run[i].id, number: level, value});
      }
    }
  };
  for (const lane of lanes.values()) {
    // Preserve intentional grouping and cross-staff/chord beaming in source files.
    if (lane.some(note => note.explicit || note.chord)) continue;
    let run: BeamNote[] = [], group = -1;
    for (const note of lane.sort((a, b) => a.onset - b.onset)) {
      const index = ends.findIndex(end => note.onset < end - 1e-6);
      const valid = !note.blocked && note.level > 0 && note.duration > 0 && note.onset >= 0 &&
        index >= 0 && note.onset + note.duration <= ends[index] + 1e-6;
      const previous = run.at(-1);
      if (!valid || index !== group || (previous && Math.abs(previous.onset + previous.duration - note.onset) > 1e-6)) {
        emit(run); run = [];
      }
      if (valid) { run.push(note); group = index; }
    }
    emit(run);
  }
  return marks;
}
