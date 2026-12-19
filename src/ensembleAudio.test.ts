import {expect,it,vi} from 'vitest';
import {EnsembleAudio} from './ensembleAudio';

const busWith=(fields:Record<string,unknown>):EnsembleAudio=>Object.assign(Object.create(EnsembleAudio.prototype),fields);

it('reads the sample-clock MIDI position rather than the independently smoothed visual estimate',()=>{
  const bus=busWith({sequencer:{currentTime:4.2,get currentHighResolutionTime(){throw new Error('smoothed clock must not be used');}}});
  expect(bus.currentTime).toBe(4.2);
});
it('uses replacement audio as the clock even when an old MIDI sequencer exists',()=>{
  const bus=busWith({mediaElement:{currentTime:8.3},sequencer:{currentTime:4.2}});
  expect(bus.currentTime).toBe(8.3);
});
it('plays the replacement audio alone and pauses an existing sequencer',async()=>{
  const midi={currentTime:4.2,play:vi.fn(),pause:vi.fn()};
  const media={currentTime:8.3,playbackRate:1,play:vi.fn().mockResolvedValue(undefined)};
  const bus=busWith({context:{state:'running'},sequencer:midi,mediaElement:media});
  await bus.play(3,.75);
  expect(midi.pause).toHaveBeenCalledOnce();expect(midi.play).not.toHaveBeenCalled();
  expect(media.currentTime).toBe(3);expect(media.playbackRate).toBe(.75);expect(media.play).toHaveBeenCalledOnce();
});
it('finishes the timeline when the MIDI clock stops just before the engraved final beat',()=>{
  const bus=busWith({sequencer:{currentTime:3.9958,isFinished:true}});
  expect(bus.ended).toBe(true);
});
it('uses replacement audio completion rather than the old MIDI completion',()=>{
  const bus=busWith({mediaElement:{ended:false},sequencer:{isFinished:true}});
  expect(bus.ended).toBe(false);
});
it('finishes when replacement audio ends even if the old MIDI is unfinished',()=>{
  const bus=busWith({mediaElement:{ended:true},sequencer:{isFinished:false}});
  expect(bus.ended).toBe(true);
});
