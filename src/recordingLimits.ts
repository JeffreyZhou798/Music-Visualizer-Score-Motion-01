import {estimateOutputBytes, validateRecordingRequest} from '../server/limits';
import type {OutputResolution} from './types';
import type {TransparentExportFormat, TransparentExportPlan} from './transparentExport';

export type RecordingPreflightInput = {
  plan: TransparentExportPlan;
  format: TransparentExportFormat;
  fps: number;
  width: number;
  height: number;
  seconds: number;
};

export type RecordingPreflightResult =
  | {ok: true}
  | {ok: false; message: string; canAdjustTo1080p30: boolean};

export function outputSizeForSettings(resolution: OutputResolution | undefined, canvas?: {width: number; height: number} | null): {width: number; height: number} {
  if (resolution === '4k') return {width: 3840, height: 2160};
  if (resolution === '1080p') return {width: 1920, height: 1080};
  const width = canvas?.width || 1920;
  const height = canvas?.height || 1080;
  return {width, height};
}

/** WebM is always allowed; ProRes is validated against the plan limits before recording starts. */
export function validateTransparentRecording(input: RecordingPreflightInput): RecordingPreflightResult {
  if (input.format === 'webm') return {ok: true};
  if (!input.plan.formats.prores) {
    return {
      ok: false,
      message: `云端 ProRes 暂不可用：${input.plan.reason || '未开启'}。可改用透明 WebM。`,
      canAdjustTo1080p30: false,
    };
  }
  const error = validateRecordingRequest(
    {fps: input.fps, width: input.width, height: input.height, seconds: input.seconds},
    input.plan.limits,
  );
  if (error) {
    const {limits} = input.plan;
    const canAdjust = input.fps !== 30
      || input.width > limits.maxWidth
      || input.height > limits.maxHeight;
    return {ok: false, message: error, canAdjustTo1080p30: canAdjust};
  }
  return {ok: true};
}

export function estimatedProResSize(fps: number, seconds: number, plan: TransparentExportPlan): number {
  return estimateOutputBytes(fps, seconds, plan.limits);
}
