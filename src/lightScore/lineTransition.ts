import type {Activation} from '../types';
import {SCORE_SCALE} from './performance';

export type LineEntry={system:number;time:number;firstX:number;lastX:number};

/** A single musical timeline shared by both hands, including when one enters a row late. */
export function lineEntries(events:Activation[]):LineEntry[]{
  const starts=new Map<number,Activation>();
  for(const event of events)if(!starts.has(event.system)||event.time<starts.get(event.system)!.time)starts.set(event.system,event);
  return [...starts.values()].sort((a,b)=>a.time-b.time)
    .map(event=>{
      const row=events.filter(note=>note.system===event.system);
      const last=row.reduce((a,b)=>a.time>b.time?a:b);
      return {system:event.system,time:event.time,firstX:event.x*SCORE_SCALE,lastX:last.x*SCORE_SCALE};
    });
}

const clamp01=(value:number)=>Math.max(0,Math.min(1,value));
// Zero speed and acceleration at both ends, so a row change has no camera kick.
const smoother=(value:number)=>{const p=clamp01(value);return p*p*p*(p*(p*6-15)+10);};

export function lineViewAt(entries:LineEntry[],time:number){
  let row=entries[0];
  for(let i=1;i<entries.length;i++){
    const entry=entries[i];
    const previous=entries[i-1];
    const lead=Math.min(.85,(entry.time-previous.time)*.28);
    const start=entry.time-lead,end=entry.time+.10;
    if(time>=start&&time<end){
      const phase=clamp01((time-start)/(end-start));
      return {system:time<entry.time?previous.system:entry.system,firstX:entry.firstX,
        fromSystem:previous.system,toSystem:entry.system,
        startTime:start,endTime:end,phase,progress:smoother(phase),fromX:previous.lastX,toX:entry.firstX,moving:true};
    }
    if(time>=entry.time)row=entry;else break;
  }
  return {system:row.system,firstX:row.firstX,fromSystem:row.system,toSystem:row.system,
    startTime:row.time,endTime:row.time,phase:1,progress:1,fromX:row.firstX,toX:row.firstX,moving:false};
}

type CameraPose={x:number;z:number;distance:number};
type PortalCameraFrame={view:ReturnType<typeof lineViewAt>|null;pose:CameraPose;fromZ:number;toZ:number;cameraDistance:number;reset:boolean};

/** Begin at the displayed camera pose, never by chasing the last note first. */
export function createPortalCamera(){
  let anchor:{system:number;start:number;phase:number;pose:CameraPose;scale:number}|null=null;
  return {update({view,pose,fromZ,toZ,cameraDistance,reset}:PortalCameraFrame):CameraPose|null{
    if(!view?.moving){anchor=null;return null;}
    if(reset||!anchor||anchor.system!==view.toSystem||anchor.start!==view.startTime){
      anchor={system:view.toSystem,start:view.startTime,phase:reset?0:view.phase,
        pose:reset?{...pose,x:view.fromX,z:fromZ}:{...pose},scale:cameraDistance};
    }
    const p=smoother((view.phase-anchor.phase)/Math.max(.000001,1-anchor.phase));
    return {x:anchor.pose.x+(view.toX-anchor.pose.x)*p,z:anchor.pose.z+(toZ-anchor.pose.z)*p,
      distance:anchor.pose.distance*cameraDistance/anchor.scale};
  }};
}

export type FlightState={position:[number,number,number];opacity:number;departing:boolean;u:number;pathFrom:Activation;to:Activation};

/** Slip out at the row edge, then fall onto the next note exactly on its onset. */
export function transferAcrossLine<T extends FlightState>(state:T,time:number,cameraRow:number):T&{lineTransfer:boolean;displaySystem:number}{
  const crossing=state.departing&&state.pathFrom.system!==state.to.system;
  if(!crossing)return {...state,opacity:state.to.system===cameraRow?state.opacity:0,lineTransfer:false,displaySystem:state.to.system};
  const {pathFrom:from,to}=state;
  const interval=Math.max(.001,to.time-from.time);
  const window=Math.min(.44,interval*.9);
  const exit=to.time-window*.53,enter=to.time-window*.46;
  if(time<exit){
    const p=clamp01((time-from.time)/(exit-from.time));
    const direction=Math.abs(from.x-to.x)>80?Math.sign(from.x-to.x):(to.system%2===1?1:-1);
    return {...state,position:[from.x*SCORE_SCALE+direction*.25*smoother(p),
      .097+.17*Math.sin(p*Math.PI*.5),from.y*SCORE_SCALE],
      opacity:state.opacity*(from.system===cameraRow?1:0)*clamp01((exit-time)/Math.min(.035,window*.12)),
      lineTransfer:true,displaySystem:from.system};
  }
  const p=clamp01((time-enter)/(to.time-enter));
  return {...state,position:[to.x*SCORE_SCALE,.097+.62*(1-p*p),to.y*SCORE_SCALE],
    opacity:time<enter?0:state.opacity*clamp01((time-enter)/Math.min(.025,window*.1)),
    lineTransfer:true,displaySystem:to.system};
}

/** Follow the direct endpoints instead of the outside of the turning loop. */
export function gentleGuideX(state:FlightState,amount:number){
  if(!state.departing||state.pathFrom.system===state.to.system)return state.position[0];
  const straight=(state.pathFrom.x+(state.to.x-state.pathFrom.x)*state.u)*SCORE_SCALE;
  return straight+(state.position[0]-straight)*Math.max(0,Math.min(1,amount))*.25;
}
