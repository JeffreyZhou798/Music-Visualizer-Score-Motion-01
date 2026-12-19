import {expect,it} from 'vitest';
import {captureFrame} from './framePacing';

it('draws at the selected capture rate on a 120Hz display, including slightly early callbacks',()=>{
  for(const fps of [30,60,120]){
    let nextAt=NaN,count=0;
    for(let frame=0;frame<240;frame++){
      const result=captureFrame(frame*1000/120+(frame%3===0?-.3:0),nextAt,fps);
      nextAt=result.nextAt;if(result.render)count++;
    }
    expect(count).toBeGreaterThanOrEqual(fps*2-1);
    expect(count).toBeLessThanOrEqual(fps*2+1);
  }
});

it('resumes after a slow frame without scheduling a burst of stale drawings',()=>{
  const result=captureFrame(1000,100,60);
  expect(result.render).toBe(true);expect(result.nextAt).toBeGreaterThan(1000);
  expect(captureFrame(1001,result.nextAt,60).render).toBe(false);
});
