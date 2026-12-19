import {useEffect, useRef, useState} from 'react';
import {BALL_RADIUS, createStage} from './lightScore/stage';
import {lightStaffColor} from './lightScore/settings';
import {renderPixelRatio} from './recordingPerformance';
import {visualTime} from './visualTiming';
import {captureFrame} from './lightScore/framePacing';
import {captureDrawnFrame,usesDrawnFrames} from './canvasCapture';
import type {ScoreStageProps} from './ScoreStage';

/** Uses the workbench clock, imported score and capture canvas for the approved study. */
export function LightScoreStage({project, timeRef, readPlaybackTime, settings, recordingCapture=false, resolution='4k', onCanvasReady, onRenderFps}: ScoreStageProps) {
  const mount=useRef<HTMLDivElement>(null);
  const current=useRef({settings,recordingCapture,resolution,onCanvasReady,onRenderFps,readPlaybackTime});
  current.current={settings,recordingCapture,resolution,onCanvasReady,onRenderFps,readPlaybackTime};
  const [error,setError]=useState('');

  useEffect(()=>{
    const holder=mount.current;
    if(!holder)return;
    let cancelled=false,frame=0;
    let stage:Awaited<ReturnType<typeof createStage>>|undefined;
    let previousSettings:typeof settings|undefined,previousTime=NaN,previousSize='',previousBackground=-1;
    let endReachedAt:number|null=null,frameStart=0,frameCount=0,nextCaptureFrame=NaN;
    let viewportWidth=holder.clientWidth,viewportHeight=holder.clientHeight;
    const staffIds=[...new Set(project.events.map(event=>event.staff))];
    const viewportObserver=new ResizeObserver(entries=>{
      viewportWidth=Math.floor(entries[0].contentRect.width);viewportHeight=Math.floor(entries[0].contentRect.height);
    });
    viewportObserver.observe(holder);
    setError('');
    current.current.onCanvasReady?.(null);
    const outputSize=()=>{
      const value=current.current;
      if(value.resolution==='4k')return {width:3840,height:2160,pixelRatio:1};
      if(value.resolution==='1080p')return {width:1920,height:1080,pixelRatio:1};
      return {width:viewportWidth,height:viewportHeight,pixelRatio:renderPixelRatio(window.devicePixelRatio||1,viewportWidth,viewportHeight,value.recordingCapture,value.settings.recordingFps||60)};
    };
    const draw=(now:number)=>{
      if(cancelled||!stage)return;
      const value=current.current,s=value.settings;
      const pacing=value.recordingCapture&&usesDrawnFrames(stage.canvas)?captureFrame(now,nextCaptureFrame,s.recordingFps||60):null;
      if(pacing&&!pacing.render&&previousSettings===s){frame=requestAnimationFrame(draw);return;}
      const playback=value.readPlaybackTime?.()??timeRef.current??0;
      if(playback>=project.duration)endReachedAt??=now;else endReachedAt=null;
      const tail=endReachedAt===null?0:(now-endReachedAt)/1000*s.speed;
      const time=visualTime(playback,project.duration,s.visualOffsetMs,tail);
      const size=outputSize(),sizeKey=`${size.width}:${size.height}:${size.pixelRatio}`;
      const changed=previousSettings!==s;
      const backgroundChanged=previousBackground!==stage.backgroundRevision;
      if(changed){
        stage.setPaperColor(s.lightPaperColor ?? 'lavender');
        stage.setBackground(s.lightBackgroundImage?.dataUrl, s.lightBackgroundDim ?? 25);
        stage.setSize(BALL_RADIUS*(s.lightBallSize??100)/100);
        stage.setColors(Object.fromEntries(staffIds.map(staff=>[staff,lightStaffColor(staff,staffIds.length,s)])));
        stage.setDepth(s.lightDepth!==false);stage.setBloom(s.lightBloom!==false);
        stage.setStrength(s.lightStrength??.65);stage.setMotion(s.lightMotion??.55);
        stage.setLongBounceSpeed(s.lightLongBounceSpeed??100);
        stage.setLineTransition(s.lightLineTransition??'gentle-flight',s.lightLineMotion??40);
        stage.setCameraAngles(s.lightCameraElevation,s.lightCameraRotation);
        stage.setCameraDistance(s.lightCameraDistance??1);
      }
      if(changed||backgroundChanged||time!==previousTime||sizeKey!==previousSize||value.recordingCapture){
        const delta=time-previousTime;
        stage.render(time,previousSize!==sizeKey||!Number.isFinite(previousTime)||Math.abs(delta)>.25,
          delta>0&&delta<=.1?Math.min(1/30,delta):0);
        captureDrawnFrame(stage.canvas);
        previousBackground=stage.backgroundRevision;previousSettings=s;previousTime=time;previousSize=sizeKey;
        if(value.recordingCapture){
          nextCaptureFrame=pacing?.nextAt??NaN;
          frameStart||=now;frameCount++;
          if(now-frameStart>=1000){value.onRenderFps?.(Math.round(frameCount*1000/(now-frameStart)));frameStart=now;frameCount=0;}
        }else{frameStart=0;frameCount=0;nextCaptureFrame=NaN;}
      }
      frame=requestAnimationFrame(draw);
    };
    void createStage(holder,project,{outputSize}).then(created=>{
      if(cancelled){created.dispose();return;}
      stage=created;
      draw(performance.now());
      current.current.onCanvasReady?.(created.canvas);
    }).catch(reason=>{if(!cancelled)setError(reason instanceof Error?reason.message:'微光琴谱加载失败');});
    return ()=>{cancelled=true;cancelAnimationFrame(frame);viewportObserver.disconnect();stage?.dispose();current.current.onCanvasReady?.(null);};
  },[project,timeRef]);

  return <div ref={mount} className="score-canvas" aria-label="微光琴谱实时预览">{error&&<p role="alert">{error}</p>}</div>;
}
