import type {Activation} from '../types';

/** First landing after a musical time, also valid when seeking backwards. */
export function landingAfter(landings:readonly Pick<Activation,'time'>[],time:number){
  let low=0,high=landings.length;
  while(low<high){const middle=(low+high)>>>1;if(landings[middle].time<=time)low=middle+1;else high=middle;}
  return low;
}

/** A mathematical contact between refreshes still gets one visible landing frame.
 * Paused/seeking renders stay exact; ordinary flight times are untouched.
 */
export function landingTimeForFrame(landings:readonly Pick<Activation,'time'>[],time:number,frameSeconds:number){
  if(!(frameSeconds>0)||!Number.isFinite(frameSeconds))return time;
  const next=landingAfter(landings,time),left=landings[next-1],right=landings[next];
  const nearest=left&&right?(time-left.time<=right.time-time?left:right):left??right;
  const radius=Math.min(1/60,frameSeconds/2);
  return nearest&&Math.abs(nearest.time-time)<=radius?nearest.time:time;
}
