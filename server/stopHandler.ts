import type {IncomingMessage, ServerResponse} from 'node:http';
import {getCloudConfig} from './cloudConfig';
import {bearerToken, readJsonBody, sendJson, verifyDeleteToken} from './http';
import {defaultSandboxOps} from './sandboxClient';

const SANDBOX_NAME = /^mov-[A-Za-z0-9-]{8,}$/;

export type StopDeps = {
  env?: Record<string, string | undefined>;
  stopSandbox?: (name: string) => Promise<void>;
  now?: () => number;
};

function extractSandboxId(pathname: string, mode: 'delete' | 'stopPost'): string | null {
  const segments = pathname.split('/').filter(Boolean);
  // /api/mov/jobs/:sandboxId  or  /api/mov/jobs/:sandboxId/stop
  const index = segments.lastIndexOf('jobs');
  if (index < 0) return null;
  const candidate = segments[index + 1];
  if (!candidate) return null;
  if (mode === 'stopPost' && segments[index + 2] !== 'stop') return null;
  try { return decodeURIComponent(candidate); } catch { return null; }
}

export function createStopHandler(mode: 'delete' | 'stopPost', deps: StopDeps = {}) {
  const now = deps.now ?? (() => Date.now());
  const stopSandbox = deps.stopSandbox ?? defaultSandboxOps.stopByName;

  return async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
    res.setHeader('Cache-Control', 'no-store');
    const expectedMethod = mode === 'delete' ? 'DELETE' : 'POST';
    if (req.method !== expectedMethod) { sendJson(res, 405, {error: `只支持 ${expectedMethod} 请求。`}); return; }
    const config = getCloudConfig(deps.env ?? process.env);
    if (!config.secret || config.secret.length < 32) { sendJson(res, 503, {error: '服务器未配置删除令牌密钥。'}); return; }
    const pathname = new URL(req.url || '/', 'http://localhost').pathname;
    const sandboxId = extractSandboxId(pathname, mode);
    if (!sandboxId || !SANDBOX_NAME.test(sandboxId)) { sendJson(res, 400, {error: '作业标识无效。'}); return; }
    let token: string | undefined;
    if (mode === 'delete') {
      token = bearerToken(req);
    } else {
      try {
        const body = await readJsonBody(req) as {deleteToken?: unknown};
        token = typeof body.deleteToken === 'string' ? body.deleteToken : undefined;
      } catch { /* verified below as missing token */ }
    }
    const check = verifyDeleteToken(config.secret, sandboxId, token, Math.floor(now() / 1000));
    if (!check.ok) { sendJson(res, check.status, {error: check.error}); return; }
    try {
      await stopSandbox(sandboxId);
      sendJson(res, 200, {stopped: true});
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/not[_\s-]?found|404/i.test(message)) { sendJson(res, 404, {error: '作业不存在或已停止。'}); return; }
      console.error('[mov/jobs] 停止作业失败：', message);
      sendJson(res, 503, {error: '停止云端作业失败，请稍后重试或等待自动到期。'});
    }
  };
}
