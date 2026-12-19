import {describe,expect,it} from 'vitest';
import {arcPoint,performanceAt,SCORE_SCALE} from './performance';
import type {Activation} from '../types';

const first:Activation={eventId:'a',scoreId:'a',time:1,duration:1.8,pitch:60,velocity:90,staff:1,x:100,y:200,system:0,kind:'attack'};
const second:Activation={...first,eventId:'b',scoreId:'b',time:2.8,x:260,pitch:64,duration:1};

describe('approved glass-ball motion',()=>{
  it('lets the long-note speed vary without changing horizontal travel or the musical endpoints',()=>{
    const rates=[.5,1,2];
    const early=rates.map(rate=>arcPoint(first,second,.04,'elastic',1,'cinematic',1.8,1.175,rate));
    expect(early[0][1]).toBeLessThan(early[1][1]);expect(early[1][1]).toBeLessThan(early[2][1]);
    expect(early[0][0]).toBe(early[1][0]);expect(early[1][0]).toBe(early[2][0]);
    const peaks=rates.map(rate=>Array.from({length:501},(_,i)=>({u:i/500,y:arcPoint(first,second,i/500,'elastic',1,'cinematic',1.8,1.175,rate)[1]}))
      .reduce((a,b)=>a.y>=b.y?a:b).u);
    expect(peaks[0]).toBeGreaterThan(peaks[1]);expect(peaks[1]).toBeGreaterThan(peaks[2]);
    for(const rate of rates){
      expect(arcPoint(first,second,0,'elastic',1,'cinematic',1.8,1.175,rate)).toEqual([first.x*SCORE_SCALE,.097,first.y*SCORE_SCALE]);
      expect(arcPoint(first,second,1,'elastic',1,'cinematic',1.8,1.175,rate)).toEqual([second.x*SCORE_SCALE,.097,second.y*SCORE_SCALE]);
      expect(performanceAt([first,second],second.time,'elastic',1,1.175,'cinematic',rate).position).toEqual([second.x*SCORE_SCALE,.097,second.y*SCORE_SCALE]);
    }
  });
  it('keeps consecutive short-note motion identical at every long-note speed setting',()=>{
    const target={...second,time:first.time+.2,duration:.15};
    for(const u of [0,.05,.25,.5,.9,1]){
      const normal=arcPoint(first,target,u,'elastic',1,'cinematic',.2,1.175,1);
      for(const rate of [.5,2])expect(arcPoint(first,target,u,'elastic',1,'cinematic',.2,1.175,rate)).toEqual(normal);
    }
  });
  it('brings the high point of long-note rebounds forward while preserving travel and landing time',()=>{
    const samples=Array.from({length:501},(_,index)=>{
      const u=index/500;
      return {u,position:arcPoint(first,second,u,'elastic',1,'cinematic',1.8,1.175)};
    });
    const peak=samples.reduce((a,b)=>a.position[1]>=b.position[1]?a:b);
    expect(peak.u).toBeGreaterThan(.36);expect(peak.u).toBeLessThan(.43);
    for(let i=1;i<samples.length;i++)expect(samples[i].position[0]).toBeGreaterThan(samples[i-1].position[0]);
    const landing=performanceAt([first,second],second.time);
    expect(landing.position).toEqual([second.x*SCORE_SCALE,.097,second.y*SCORE_SCALE]);
  });
  it('kicks up more firmly from short-note contact while keeping the next landing anchored',()=>{
    const target={...second,time:first.time+.2,duration:.15};
    const before=(u:number)=>arcPoint(first,target,u,'elastic',1,'cinematic',.2,0)[1]-.097;
    const after=(u:number)=>arcPoint(first,target,u,'elastic',1,'cinematic',.2,1.175)[1]-.097;
    expect(after(.005)).toBeGreaterThan(before(.005)*1.5);
    expect(after(.5)).toBeGreaterThan(before(.5)*1.2);
    expect(after(0)).toBe(0);expect(after(1)).toBe(0);
  });
  it('adds a contact accent to long notes without turning their middle into a larger jump',()=>{
    const old=(u:number)=>arcPoint(first,second,u,'elastic',1,'cinematic',1.8,0)[1]-.097;
    const next=(u:number)=>arcPoint(first,second,u,'elastic',1,'cinematic',1.8,1.175)[1]-.097;
    expect(next(.005)).toBeGreaterThan(old(.005)*1.25);
    expect(next(.5)).toBeLessThan(old(.5)*1.01);
  });
  it('starts towards the next short note immediately and crosses each landing without waiting',()=>{
    const notes=[first,second,{...second,eventId:'c',scoreId:'c',time:3,x:310}].map((note,index)=>({...note,time:1+index*.2,duration:.15}));
    for(const onset of [1,1.2]){
      const at=performanceAt(notes,onset),justAfter=performanceAt(notes,onset+.001);
      expect(at.departing).toBe(true);expect(at.u).toBeCloseTo(0,10);
      expect(justAfter.departing).toBe(true);
      expect(justAfter.position[0]).toBeGreaterThan(at.position[0]);
      expect(justAfter.position[1]).toBeGreaterThan(.097);
    }
  });
  it('keeps a real rest distinct from consecutive short notes',()=>{
    const notes=[{...first,duration:.1},{...second,time:3}];
    const resting=performanceAt(notes,1.5),approaching=performanceAt(notes,2.7);
    expect(resting.departing).toBe(false);
    expect(resting.position[0]).toBe(first.x*SCORE_SCALE);
    expect(approaching.departing).toBe(true);
  });
  it('travels through a sustained interval instead of hovering or waiting at the first note',()=>{
    const early=performanceAt([first,second],1.5),late=performanceAt([first,second],2.2);
    expect(early.departing).toBe(true);expect(late.departing).toBe(true);
    expect(early.position[0]).toBeGreaterThan(first.x*SCORE_SCALE);
    expect(late.position[0]).toBeGreaterThan(early.position[0]);
    expect(late.position[0]).toBeLessThan(second.x*SCORE_SCALE);
  });
  it('arrives exactly on the next note without deformation or landing rebound',()=>{
    for(const t of [second.time,second.time+.02,second.time+.1]){
      const state=performanceAt([first,second],t);
      expect(state.position).toEqual([second.x*SCORE_SCALE,.097,second.y*SCORE_SCALE]);
      expect(state.squashX).toBe(1);expect(state.squashY).toBe(1);expect(state.secondaryBounce).toBe(0);
    }
  });
  it('anchors the endpoints of both same-row and turning flights',()=>{
    for(const target of [second,{...second,system:1,y:500}]){
      expect(arcPoint(first,target,0)).toEqual([first.x*SCORE_SCALE,.097,first.y*SCORE_SCALE]);
      const end=arcPoint(first,target,1);
      expect(end[0]).toBeCloseTo(target.x*SCORE_SCALE,12);
      expect(end[1]).toBeCloseTo(.097,12);
      expect(end[2]).toBeCloseTo(target.y*SCORE_SCALE,12);
    }
  });
});
