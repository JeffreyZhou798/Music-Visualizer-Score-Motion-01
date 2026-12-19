import {expect,it} from 'vitest';
import {audibleSongTime} from './audioTiming';

it('uses the audible output clock for previews, including a later main-thread frame',()=>{
  const stamp={contextTime:9.94,performanceTime:1000};
  expect(audibleSongTime(4,10,1000,stamp,1,false)).toBeCloseTo(3.94);
  expect(audibleSongTime(4.02,10.02,1020,stamp,1,false)).toBeCloseTo(3.96);
});
it('uses the captured audio clock for export instead of adding speaker latency to the movie',()=>{
  for(const rate of [.5,1,2])expect(audibleSongTime(4,10,1000,{contextTime:9.84,performanceTime:1000},rate,true,.2)).toBe(4);
});
it('scales output compensation by playback rate while retaining initial silence',()=>{
  expect(audibleSongTime(0,10,1000,{contextTime:9.94,performanceTime:1000},2,false)).toBeCloseTo(-.12);
});
it('falls back to reported latency for unsupported, zero, stale, or invalid timestamps',()=>{
  for(const stamp of [undefined,{contextTime:0,performanceTime:0},{contextTime:NaN,performanceTime:1000},{contextTime:9,performanceTime:1}])
    expect(audibleSongTime(4,10,1000,stamp,1,false,.06)).toBeCloseTo(3.94);
});
it('bounds abnormal output estimates without advancing the picture past the audio graph',()=>{
  expect(audibleSongTime(4,10,1000,{contextTime:11,performanceTime:1000},1,false)).toBe(4);
  expect(audibleSongTime(4,10,1000,{contextTime:1,performanceTime:1000},1,false)).toBe(3.5);
});
