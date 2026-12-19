import {expect,it} from 'vitest';
import {landingAfter} from './timeline';

it('finds only potentially visible landings for forward playback and backwards seeking',()=>{
  const landings=Array.from({length:10000},(_,time)=>({time:time*.1}));
  for(const time of [800,2.3,0,-1,9999,20]){
    const start=landingAfter(landings,time-2.3),end=landingAfter(landings,time);
    expect(landings.slice(start,end)).toEqual(landings.filter(note=>note.time>time-2.3&&note.time<=time));
    expect(end-start).toBeLessThanOrEqual(24);
  }
});

it('shows exact contacts when refreshes fall between onsets, without adding a pause between short notes',async()=>{
  const {landingTimeForFrame}=await import('./timeline');
  const {performanceAt,SCORE_SCALE}=await import('./performance');
  const notes=Array.from({length:15},(_,i)=>({eventId:`${i}`,scoreId:`${i}`,time:1+i*.2,duration:.18,pitch:60,velocity:90,staff:1,x:100+i*20,y:200,system:0,kind:'attack' as const}));
  for(const fps of [30,60,120]){
    const dt=1/fps;
    const frames=Array.from({length:Math.ceil(4/dt)},(_,i)=>i*dt+.003);
    for(const note of notes){
      const contacts=frames.filter(time=>landingTimeForFrame(notes,time,dt)===note.time);
      expect(contacts).toHaveLength(1);
      const contact=performanceAt(notes,landingTimeForFrame(notes,contacts[0],dt),'elastic',.9125,.9705,'cinematic',2);
      expect(contact.position).toEqual([note.x*SCORE_SCALE,.097,note.y*SCORE_SCALE]);
      expect(Math.abs(contacts[0]-note.time)).toBeLessThanOrEqual(dt/2);
      if(note!==notes.at(-1)){
        const nextTime=landingTimeForFrame(notes,contacts[0]+dt,dt);
        const next=performanceAt(notes,nextTime);
        expect(next.position[0]).toBeGreaterThan(contact.position[0]);
        expect(next.position[1]).toBeGreaterThan(.097);
      }
    }
  }
});

it('leaves seeking and the middle of each flight at their requested times',async()=>{
  const {landingTimeForFrame}=await import('./timeline');
  const notes=[{time:1},{time:1.2}];
  expect(landingTimeForFrame(notes,1.003,0)).toBe(1.003);
  expect(landingTimeForFrame(notes,1.1,1/60)).toBe(1.1);
  expect(landingTimeForFrame(notes,1.04,1)).toBe(1.04);
});
