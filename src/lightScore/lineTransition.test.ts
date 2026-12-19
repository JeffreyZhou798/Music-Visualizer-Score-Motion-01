import {expect,it} from 'vitest';
import {lineEntries,lineViewAt,transferAcrossLine,gentleGuideX,createPortalCamera} from './lineTransition';
import {performanceAt,scorePathPoint,SCORE_SCALE} from './performance';
import type {Activation} from '../types';

const a:Activation={eventId:'a',scoreId:'a',time:1,duration:1,pitch:60,velocity:90,staff:1,x:100,y:200,system:0,kind:'attack'};
const b:Activation={...a,eventId:'b',scoreId:'b',time:2,x:120,y:600,system:1};
const entries=lineEntries([a,b]);
const displayed=(time:number,notes=[a,b],row=time<2?0:1)=>transferAcrossLine(performanceAt(notes,time),time,row);

it.each([[8, 1], [1, 8]])('moves directly from the displayed camera at %s toward %s without overshoot or zoom drift', (startX, endX) => {
  const camera = createPortalCamera();
  const lines = [{system: 0, time: 0, firstX: 1, lastX: startX + 3}, {system: 1, time: 3, firstX: endX, lastX: endX + 3}];
  let pose = {x: startX, z: 2, distance: 1.7};
  const initial = lineViewAt(lines, 2.2);
  expect(initial.moving).toBe(true);
  pose = camera.update({view: initial, pose, fromZ: 2, toZ: 7, cameraDistance: 1, reset: false})!;
  expect(pose).toEqual({x: startX, z: 2, distance: 1.7});
  let worldX = pose.x - 3.4 * pose.distance;
  for (let i = 1; i <= 90; i++) {
    const next = camera.update({view: lineViewAt(lines, 2.2 + i * .009999), pose, fromZ: 2, toZ: 7, cameraDistance: 1, reset: false})!;
    expect(next.x).toBeGreaterThanOrEqual(Math.min(startX, endX));
    expect(next.x).toBeLessThanOrEqual(Math.max(startX, endX));
    expect((next.x - pose.x) * Math.sign(endX - startX)).toBeGreaterThanOrEqual(0);
    expect((next.x - 3.4 * next.distance - worldX) * Math.sign(endX - startX)).toBeGreaterThanOrEqual(0);
    expect(next.z).toBeGreaterThanOrEqual(pose.z);
    expect(next.distance).toBe(1.7);
    worldX = next.x - 3.4 * next.distance;
    pose = next;
  }
  expect(pose.x).toBeCloseTo(endX, 4);
  expect(pose.z).toBeCloseTo(7, 4);
  expect(camera.update({view: lineViewAt(lines, 3.2), pose, fromZ: 2, toZ: 7, cameraDistance: 1, reset: false})).toBeNull();
});

it('keeps explicit zoom responsive and seeking deterministic during a row change', () => {
  const camera = createPortalCamera();
  const view = lineViewAt(entries, 1.9);
  const frame = {view, pose: {x: 3, z: 2, distance: 2}, fromZ: 2, toZ: 7, cameraDistance: 1, reset: false};
  expect(camera.update(frame)?.distance).toBe(2);
  expect(camera.update({...frame, cameraDistance: .5})?.distance).toBe(1);
  const seek = camera.update({...frame, reset: true});
  expect(camera.update({...frame, reset: true, pose: {...frame.pose, x: 99, z: 88}})).toEqual(seek);
});

it('starts moving the camera before the next onset, without a discontinuity on the onset',()=>{
  const start=2-.28;
  expect(lineViewAt(entries,start-.001).moving).toBe(false);
  expect(lineViewAt(entries,start).progress).toBe(0);
  expect(lineViewAt(entries,1.9).progress).toBeGreaterThan(0);
  expect(lineViewAt(entries,1.9999).system).toBe(0);
  expect(lineViewAt(entries,2).system).toBe(1);
  expect(Math.abs(lineViewAt(entries,2.0001).progress-lineViewAt(entries,1.9999).progress)).toBeLessThan(.002);
  expect(lineViewAt(entries,2.1).moving).toBe(false);
  const before=lineViewAt(entries,1.9);
  lineViewAt(entries,2.5);
  expect(lineViewAt(entries,1.9)).toEqual(before);
});

it('has a gentle takeoff, a brief hidden transfer, then a visible accelerating fall to the exact note',()=>{
  const outgoing=displayed(1.5);
  expect(outgoing.displaySystem).toBe(0);expect(outgoing.opacity).toBe(1);
  expect(outgoing.position[1]).toBeGreaterThan(.097);
  expect(displayed(1.78).opacity).toBe(0);
  const early=displayed(1.84),late=displayed(1.95),last=displayed(1.99999),landed=displayed(2);
  expect(early.displaySystem).toBe(1);expect(early.opacity).toBe(1);
  expect(early.position[0]).toBe(b.x*SCORE_SCALE);expect(early.position[2]).toBe(b.y*SCORE_SCALE);
  expect(early.position[1]).toBeGreaterThan(late.position[1]);expect(late.position[1]).toBeGreaterThan(last.position[1]);
  expect(landed.position).toEqual([b.x*SCORE_SCALE,.097,b.y*SCORE_SCALE]);expect(landed.opacity).toBe(1);
  expect(last.position[1]-.097).toBeLessThan(.001);
});

it('adapts to short intervals without erasing the outgoing landing or shifting the next onset',()=>{
  const quick={...b,time:1.12};
  expect(displayed(1,[a,quick],0).position).toEqual([a.x*SCORE_SCALE,.097,a.y*SCORE_SCALE]);
  expect(displayed(1.10,[a,quick],0).displaySystem).toBe(1);
  const landed=displayed(1.12,[a,quick],1);
  expect(landed.position).toEqual([b.x*SCORE_SCALE,.097,b.y*SCORE_SCALE]);expect(landed.opacity).toBe(1);
});

it('keeps an old resting hand from reappearing after the new row begins',()=>{
  expect(displayed(2.2,[a],1).opacity).toBe(0);
});

it('lets a late entering hand drop onto its own onset instead of landing early',()=>{
  const late={...b,time:2.25,staff:2};
  const old={...a,staff:2,duration:1.25};
  const falling=displayed(2.16,[old,late],1);
  expect(falling.opacity).toBe(1);expect(falling.position[1]).toBeGreaterThan(.097);
  const landed=displayed(2.25,[old,late],1);
  expect(landed.opacity).toBe(1);expect(landed.position).toEqual([late.x*SCORE_SCALE,.097,late.y*SCORE_SCALE]);
});

it('does not let a much later hand pull the camera back to the departed row',()=>{
  const late={...b,time:3.25};
  expect(displayed(2.5,[a,late],1).opacity).toBe(0);
  expect(displayed(3.15,[a,late],1).displaySystem).toBe(1);
  expect(displayed(3.15,[a,late],1).opacity).toBe(1);
});

it('keeps the normal within-row flight intact in portal mode',()=>{
  const sameRow={...b,system:0};
  const state=performanceAt([a,sameRow],1.5);
  const result=transferAcrossLine(state,1.5,0);
  expect(result.position).toEqual(state.position);expect(result.opacity).toBe(1);expect(result.lineTransfer).toBe(false);
});

it('shrinks the turning loop and gives the camera an even smaller outward guide',()=>{
  const full=scorePathPoint(a,b,.5,'cinematic',1),gentle=scorePathPoint(a,b,.5,'cinematic',.4);
  expect(gentle[0]).toBeLessThan(full[0]);expect(gentle[1]).toBe(full[1]);
  const state=performanceAt([a,b],1.5,'elastic',1,1,'cinematic',1,.4);
  const direct=(a.x+b.x)/2*SCORE_SCALE;
  expect(Math.abs(gentleGuideX(state,.4)-direct)).toBeLessThan(Math.abs(state.position[0]-direct)*.11);
  for(const scale of [.2,.4,1]){
    expect(scorePathPoint(a,b,0,'cinematic',scale)).toEqual([a.x,a.y]);
    expect(scorePathPoint(a,b,1,'cinematic',scale)).toEqual([b.x,b.y]);
  }
});
