const drawnFrameTracks=new WeakMap<HTMLCanvasElement,CanvasCaptureMediaStreamTrack>();

export function createCanvasCapture(canvas:HTMLCanvasElement,fps:number,manual=false){
  let stream=canvas.captureStream(manual?0:fps);
  let track=stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack|undefined;
  if(manual&&typeof track?.requestFrame!=='function'){
    stream.getTracks().forEach(item=>item.stop());
    stream=canvas.captureStream(fps);track=undefined;
  }
  if(manual&&track)drawnFrameTracks.set(canvas,track);
  let released=false;
  return {stream,release(){
    if(released)return;released=true;
    if(drawnFrameTracks.get(canvas)===track)drawnFrameTracks.delete(canvas);
    stream.getTracks().forEach(item=>item.stop());
  }};
}

export const usesDrawnFrames=(canvas:HTMLCanvasElement)=>drawnFrameTracks.has(canvas);
export const captureDrawnFrame=(canvas:HTMLCanvasElement)=>drawnFrameTracks.get(canvas)?.requestFrame();
