import {expect,it,vi} from 'vitest';
import {createCanvasCapture,captureDrawnFrame,usesDrawnFrames} from './canvasCapture';

it('captures each completed drawing once and releases the video track without touching audio',()=>{
  const track={requestFrame:vi.fn(),stop:vi.fn()};
  const captureStream=vi.fn(()=>({getVideoTracks:()=>[track],getTracks:()=>[track]}));
  const canvas={captureStream} as unknown as HTMLCanvasElement;
  const capture=createCanvasCapture(canvas,60,true);
  expect(captureStream).toHaveBeenCalledWith(0);expect(usesDrawnFrames(canvas)).toBe(true);
  captureDrawnFrame(canvas);captureDrawnFrame(canvas);
  expect(track.requestFrame).toHaveBeenCalledTimes(2);
  capture.release();capture.release();captureDrawnFrame(canvas);
  expect(track.stop).toHaveBeenCalledOnce();expect(usesDrawnFrames(canvas)).toBe(false);
  expect(track.requestFrame).toHaveBeenCalledTimes(2);
});

it('keeps automatic capture as the fallback when requestFrame is unavailable',()=>{
  const track={stop:vi.fn()};
  const captureStream=vi.fn(()=>({getVideoTracks:()=>[track],getTracks:()=>[track]}));
  const canvas={captureStream} as unknown as HTMLCanvasElement;
  const capture=createCanvasCapture(canvas,60,true);
  expect(captureStream.mock.calls).toEqual([[0],[60]]);
  expect(usesDrawnFrames(canvas)).toBe(false);
  capture.release();expect(track.stop).toHaveBeenCalledTimes(2);
});
