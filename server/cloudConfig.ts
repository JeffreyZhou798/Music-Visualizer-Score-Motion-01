import {limitsFromEnv, type TransparentExportLimits} from './limits';

export type CloudConfig = {
  enabled: boolean;
  reason?: string;
  secret: string;
  origins: string[];
  limits: TransparentExportLimits;
  maxConcurrent: number;
  region?: string;
};

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

export function getCloudConfig(env: Record<string, string | undefined> = process.env): CloudConfig {
  const limits = limitsFromEnv(env);
  const secret = env.MOV_JOB_SECRET || '';
  const origins = (env.PUBLIC_SITE_ORIGIN || '')
    .split(',').map(item => item.trim().replace(/\/+$/, '')).filter(Boolean);
  const maxConcurrent = positiveInt(env.MOV_MAX_CONCURRENT, 2);
  const region = env.MOV_REGION || env.VERCEL_REGION || undefined;
  const enabledFlag = env.MOV_CLOUD_ENABLED === 'true';
  let reason = '';
  if (!enabledFlag) reason = '云端 ProRes 未开启（MOV_CLOUD_ENABLED 未设为 true）';
  else if (secret.length < 32) reason = '服务器缺少 MOV_JOB_SECRET（至少 32 个字符）';
  else if (!origins.length) reason = '服务器缺少 PUBLIC_SITE_ORIGIN 配置';
  const enabled = !reason;
  const config: CloudConfig = {enabled, secret, origins, limits, maxConcurrent};
  if (reason) config.reason = reason;
  if (region) config.region = region;
  return config;
}

