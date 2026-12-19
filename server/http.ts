import {createHmac, timingSafeEqual} from 'node:crypto';
import type {IncomingMessage, ServerResponse} from 'node:http';

export function parseOrigins(value: string | undefined): string[] {
  if (!value) return [];
  return value.split(',').map(item => item.trim().replace(/\/+$/, '')).filter(Boolean);
}

export function requestOrigin(req: IncomingMessage): string {
  return String(req.headers.origin || '').trim().replace(/\/+$/, '');
}

export function originAllowed(req: IncomingMessage, allowedOrigins: string[]): boolean {
  const origin = requestOrigin(req);
  return Boolean(origin) && allowedOrigins.includes(origin);
}

export function sendJson(res: ServerResponse, status: number, data: unknown, extraHeaders: Record<string, string> = {}): void {
  if (res.headersSent) return;
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

export async function readJsonBody(req: IncomingMessage, limitBytes = 32 * 1024): Promise<unknown> {
  // Vercel's Node runtime may pre-parse JSON bodies into req.body, while tests
  // and plain http servers expose only the readable stream. Support both.
  const preParsed = (req as unknown as {body?: unknown}).body;
  if (preParsed !== undefined) {
    if (preParsed === null || preParsed === '') return {};
    if (typeof preParsed === 'object' && !Buffer.isBuffer(preParsed)) return preParsed;
    const text = Buffer.isBuffer(preParsed) ? preParsed.toString('utf8') : String(preParsed);
    if (Buffer.byteLength(text) > limitBytes) throw new Error('请求体过大。');
    try { return JSON.parse(text); } catch { throw new Error('请求 JSON 无效。'); }
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > limitBytes) throw new Error('请求体过大。');
    chunks.push(buffer);
  }
  if (!size) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new Error('请求 JSON 无效。');
  }
}

export function signDeleteToken(secret: string, sandboxId: string, expiresAtSeconds: number): string {
  const signature = createHmac('sha256', secret).update(`${sandboxId}:${expiresAtSeconds}`).digest('base64url');
  return `${signature}.${expiresAtSeconds}`;
}

export type DeleteTokenCheck = {ok: true} | {ok: false; status: number; error: string};

export function verifyDeleteToken(secret: string, sandboxId: string, token: string | undefined, nowSeconds = Math.floor(Date.now() / 1000)): DeleteTokenCheck {
  if (!secret || secret.length < 32) return {ok: false, status: 503, error: '删除令牌密钥未配置。'};
  if (!token) return {ok: false, status: 401, error: '缺少删除令牌。'};
  const separator = token.lastIndexOf('.');
  if (separator <= 0) return {ok: false, status: 403, error: '删除令牌无效。'};
  const provided = token.slice(0, separator);
  const expires = Number(token.slice(separator + 1));
  if (!Number.isFinite(expires) || expires <= 0) return {ok: false, status: 403, error: '删除令牌无效。'};
  const expected = createHmac('sha256', secret).update(`${sandboxId}:${expires}`).digest('base64url');
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return {ok: false, status: 403, error: '删除令牌无效。'};
  if (expires <= nowSeconds) return {ok: false, status: 410, error: '删除令牌已过期。'};
  return {ok: true};
}

export function bearerToken(req: IncomingMessage): string | undefined {
  const header = req.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match?.[1];
}
