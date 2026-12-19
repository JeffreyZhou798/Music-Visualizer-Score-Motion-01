import type {Activation} from './types';

export type ScoreTimeEntry = {tstamp: number; on?: string[]; off?: string[]};
export type PlaybackNote = {id: string; pitch: number; staff: number; tieStop?: boolean};
type Position = {x: number; y: number; system: number};

/** Use engraving IDs, including expanded repetitions, instead of guessing by pitch. */
export function scorePlaybackEvents(notes: PlaybackNote[], geometry: Map<string, Position>,
  timemap: ScoreTimeEntry[], expansion: Record<string, string[]>) {
  const byId = new Map(notes.map(note => [note.id, note]));
  const events: Activation[] = [];
  const active = new Map<string, Activation>();
  for (const entry of timemap) {
    const time = entry.tstamp / 1000;
    for (const id of entry.off || []) {
      const event = active.get(id);
      if (event) event.duration = Math.max(0, time - event.time);
      active.delete(id);
    }
    for (const id of entry.on || []) {
      const sourceId = byId.has(id) ? id : expansion[id]?.find(candidate => byId.has(candidate));
      const note = sourceId ? byId.get(sourceId) : undefined;
      const position = sourceId ? geometry.get(sourceId) : undefined;
      if (!note || !position) continue;
      const event: Activation = {eventId: `xml-${id}-${events.length}`, scoreId: note.id,
        time, duration: 0, pitch: note.pitch, velocity: 80, staff: note.staff, ...position,
        kind: note.tieStop ? 'sustain' : 'attack', ...(note.tieStop ? {visualOnly: true} : {})};
      events.push(event);
      active.set(id, event);
    }
  }
  return events;
}

export function generatedMidiFile(base64: string, title: string) {
  const bytes = Uint8Array.from(atob(base64), character => character.charCodeAt(0));
  return new File([bytes], `${title}.mid`, {type: 'audio/midi', lastModified: 0});
}
