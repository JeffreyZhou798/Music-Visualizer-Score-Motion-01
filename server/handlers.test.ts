import {Readable} from 'node:stream';
import type {IncomingMessage, ServerResponse} from 'node:http';
import {describe, expect, it, vi} from 'vitest';
import configDefault, {createConfigHandler} from '../api/mov/config';
import {createJobsHandler} from './jobsHandler';
import {createStopHandler} from './stopHandler';
import {signDeleteToken} from './http';
import type {CreateJobSandboxOptions, JobSandbox, SandboxOps} from './sandboxClient';

const SECRET = 's'.repeat(48);
const ENV = {
  MOV_CLOUD_ENABLED: 'true',
  MOV_JOB_SECRET: SECRET,
  PUBLIC_SITE_ORIGIN: 'https://site.example',
  MOV_MAX_CONCURRENT: '2',
};
const VALID_BODY = {fps: 30, width: 1920, height: 1080, seconds: 30};

function makeReq(input: {method?: string; url?: string; headers?: Record<string, string>; body?: unknown}): IncomingMessage {
  const {method = 'GET', url = '/', headers = {}, body} = input;
  const text = body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body);
  const stream = Readable.from(text === undefined ? [] : [Buffer.from(text)]);
  return Object.assign(stream, {method, url, headers}) as unknown as IncomingMessage;
}

function makeRes() {
  let resolveDone!: () => void;
  const done = new Promise<void>(resolve => { resolveDone = resolve; });
  const captured: {status: number; headers: Record<string, string>; body: string} = {status: 200, headers: {}, body: ''};
  const res = {
    headersSent: false,
    setHeader(key: string, value: string) { captured.headers[key.toLowerCase()] = value; },
    writeHead(status: number, headers?: Record<string, string>) {
      captured.status = status;
      this.headersSent = true;
      if (headers) for (const [key, value] of Object.entries(headers)) captured.headers[key.toLowerCase()] = value;
    },
    end(body?: string) { if (body) captured.body += body; resolveDone(); },
  };
  return {res: res as unknown as ServerResponse, done, captured};
}

function createFakeSandbox() {
  let currentName = '';
  const sandbox = {
    name: '',
    domain: vi.fn(() => 'https://mov-1.vercel.run'),
    writeFiles: vi.fn(async () => {}),
    runCommand: vi.fn(async (_params: {cmd: string; args?: string[]; detached?: boolean; [key: string]: unknown}) => ({exitCode: 0, stdout: async () => '', stderr: async () => ''})),
    stop: vi.fn(async () => ({})),
  };
  const ops = {
    create: vi.fn(async (options: CreateJobSandboxOptions) => {
      currentName = options.name;
      sandbox.name = options.name;
      return sandbox as unknown as JobSandbox;
    }),
    stopByName: vi.fn(async () => {}),
    countActive: vi.fn(async () => 0),
  };
  return {sandbox, ops, currentName: () => currentName};
}

async function call(handler: (req: IncomingMessage, res: ServerResponse) => unknown, input: Parameters<typeof makeReq>[0]) {
  const {res, done, captured} = makeRes();
  await handler(makeReq(input), res);
  await done;
  return {status: captured.status, headers: captured.headers, body: captured.body ? JSON.parse(captured.body) : undefined};
}

describe('config handler', () => {
  it('exposes the documented limits when cloud ProRes is enabled', async () => {
    const result = await call(createConfigHandler(() => ENV) as never, {method: 'GET', url: '/api/mov/config'});
    expect(result.status).toBe(200);
    expect(result.headers['cache-control']).toBe('no-store');
    expect(result.body).toMatchObject({enabled: true, formats: {webm: true, prores: true}});
    expect(result.body.reason).toBeUndefined();
    expect(result.body.limits.maxSecondsByFps).toEqual({30: 300, 60: 180});
  });

  it('reports visible reasons for disabled, missing secret, or missing origin', async () => {
    const disabled = await call(createConfigHandler(() => ({})) as never, {method: 'GET'});
    expect(disabled.body).toMatchObject({enabled: false, formats: {webm: true, prores: false}});
    expect(disabled.body.reason).toContain('MOV_CLOUD_ENABLED');
    const noSecret = await call(createConfigHandler(() => ({...ENV, MOV_JOB_SECRET: 'short'})) as never, {method: 'GET'});
    expect(noSecret.body.formats.prores).toBe(false);
    expect(noSecret.body.reason).toContain('MOV_JOB_SECRET');
    const noOrigin = await call(createConfigHandler(() => ({...ENV, PUBLIC_SITE_ORIGIN: ''})) as never, {method: 'GET'});
    expect(noOrigin.body.formats.prores).toBe(false);
    expect(noOrigin.body.reason).toContain('PUBLIC_SITE_ORIGIN');
    const wrongMethod = await call(createConfigHandler(() => ENV) as never, {method: 'POST'});
    expect(wrongMethod.status).toBe(405);
  });

  it('default export is a Vercel-style handler', () => {
    expect(typeof configDefault).toBe('function');
  });
});

describe('jobs handler', () => {
  it('creates a 45-minute non-persistent sandbox, installs ffmpeg, starts the server and returns credentials', async () => {
    const fake = createFakeSandbox();
    const handler = createJobsHandler({
      env: ENV, sandbox: fake.ops as unknown as SandboxOps,
      script: '// sandbox server script', waitHealth: async () => true, now: () => 1_800_000_000_000,
    });
    const result = await call(handler, {
      method: 'POST', url: '/api/mov/jobs',
      headers: {origin: 'https://site.example', 'content-type': 'application/json'},
      body: VALID_BODY,
    });
    expect(result.status).toBe(201);
    expect(result.headers['cache-control']).toBe('no-store');
    expect(Object.keys(result.body).sort()).toEqual(['baseUrl', 'deleteToken', 'limits', 'sandboxId', 'token']);
    expect(result.body.sandboxId).toMatch(/^mov-[0-9a-f-]+$/);
    expect(result.body.baseUrl).toBe('https://mov-1.vercel.run');
    expect(result.body.deleteToken).toContain('.');

    const options = fake.ops.create.mock.calls[0][0];
    expect(options.timeout).toBe(2_700_000);
    expect(options.persistent).toBe(false);
    expect(options.ports).toEqual([8080]);
    expect(options.env.MOV_JOB_TOKEN).toBe(result.body.token);
    expect(options.env.PUBLIC_SITE_ORIGIN).toBe('https://site.example');
    expect(options.env.MOV_MAX_SECONDS_30).toBe('300');
    expect(options.env.DEBIAN_FRONTEND).toBe('noninteractive');
    expect(fake.sandbox.writeFiles).toHaveBeenCalledWith([{path: 'server.mjs', content: '// sandbox server script'}]);
    const commands = fake.sandbox.runCommand.mock.calls.map(call => call[0]);
    expect(commands.some(command => command.cmd === 'apt-get' && command.args?.[0] === 'update')).toBe(true);
    expect(commands.some(command => command.cmd === 'apt-get' && command.args?.includes('ffmpeg'))).toBe(true);
    expect(commands.some(command => command.cmd === 'sh')).toBe(true);
    expect(commands.some(command => command.cmd === 'node' && command.detached === true)).toBe(true);
    expect(fake.sandbox.stop).not.toHaveBeenCalled();
  });

  it('rejects disabled cloud, foreign origins and invalid recording parameters before creating a sandbox', async () => {
    const fake = createFakeSandbox();
    const disabled = await call(createJobsHandler({env: {...ENV, MOV_CLOUD_ENABLED: 'false'}, sandbox: fake.ops as unknown as SandboxOps}), {
      method: 'POST', url: '/api/mov/jobs', headers: {origin: 'https://site.example'}, body: VALID_BODY,
    });
    expect(disabled.status).toBe(503);
    expect(disabled.body.error).toContain('MOV_CLOUD_ENABLED');

    const handler = createJobsHandler({env: ENV, sandbox: fake.ops as unknown as SandboxOps, script: 'x', waitHealth: async () => true});
    const foreign = await call(handler, {method: 'POST', url: '/api/mov/jobs', headers: {origin: 'https://evil.example'}, body: VALID_BODY});
    expect(foreign.status).toBe(403);
    const badFps = await call(handler, {method: 'POST', url: '/api/mov/jobs', headers: {origin: 'https://site.example'}, body: {...VALID_BODY, fps: 120}});
    expect(badFps.status).toBe(400);
    const tooBig = await call(handler, {method: 'POST', url: '/api/mov/jobs', headers: {origin: 'https://site.example'}, body: {...VALID_BODY, width: 3840, height: 2160}});
    expect(tooBig.status).toBe(400);
    expect(fake.ops.create).not.toHaveBeenCalled();
  });

  it('accepts a same-origin request that omits the Origin header', async () => {
    const fake = createFakeSandbox();
    const handler = createJobsHandler({env: ENV, sandbox: fake.ops as unknown as SandboxOps, script: 'x', waitHealth: async () => true});
    const result = await call(handler, {method: 'POST', url: '/api/mov/jobs', body: VALID_BODY});
    expect(result.status).toBe(201);
    expect(fake.ops.create).toHaveBeenCalledOnce();
  });

  it('stops the sandbox and returns a readable 503 when health check fails', async () => {
    const fake = createFakeSandbox();
    const handler = createJobsHandler({env: ENV, sandbox: fake.ops as unknown as SandboxOps, script: 'x', waitHealth: async () => false});
    const result = await call(handler, {method: 'POST', url: '/api/mov/jobs', headers: {origin: 'https://site.example'}, body: VALID_BODY});
    expect(result.status).toBe(503);
    expect(result.body.error).toContain('启动超时');
    expect(result.body.error).toContain('60 秒');
    expect(fake.sandbox.stop).toHaveBeenCalledOnce();
  });

  it('returns 503 with a readable reason when apt fails', async () => {
    const fake = createFakeSandbox();
    fake.sandbox.runCommand.mockResolvedValueOnce({exitCode: 100, stdout: async () => '', stderr: async () => 'E: Could not get lock'});
    const handler = createJobsHandler({env: ENV, sandbox: fake.ops as unknown as SandboxOps, script: 'x', waitHealth: async () => true});
    const result = await call(handler, {method: 'POST', url: '/api/mov/jobs', headers: {origin: 'https://site.example'}, body: VALID_BODY});
    expect(result.status).toBe(503);
    expect(result.body.error).toContain('apt-get update');
    expect(fake.sandbox.stop).toHaveBeenCalledOnce();
  });

  it('limits concurrent active sandboxes', async () => {
    const fake = createFakeSandbox();
    fake.ops.countActive.mockResolvedValue(2);
    const handler = createJobsHandler({env: ENV, sandbox: fake.ops as unknown as SandboxOps, script: 'x', waitHealth: async () => true});
    const result = await call(handler, {method: 'POST', url: '/api/mov/jobs', headers: {origin: 'https://site.example'}, body: VALID_BODY});
    expect(result.status).toBe(429);
    expect(fake.ops.create).not.toHaveBeenCalled();
  });
});

describe('stop handlers', () => {
  const sandboxId = 'mov-12345678-1234-1234-1234-123456789abc';
  const nowSeconds = 1_800_000_000;

  it('verifies the HMAC delete token on DELETE and stops the sandbox', async () => {
    const stopSandbox = vi.fn(async () => {});
    const handler = createStopHandler('delete', {env: ENV, stopSandbox, now: () => nowSeconds * 1000});
    const token = signDeleteToken(SECRET, sandboxId, nowSeconds + 60);
    const ok = await call(handler, {method: 'DELETE', url: `/api/mov/jobs/${sandboxId}`, headers: {authorization: `Bearer ${token}`}});
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({stopped: true});
    expect(stopSandbox).toHaveBeenCalledWith(sandboxId);

    const missing = await call(handler, {method: 'DELETE', url: `/api/mov/jobs/${sandboxId}`});
    expect(missing.status).toBe(401);
    const forged = await call(handler, {method: 'DELETE', url: `/api/mov/jobs/${sandboxId}`, headers: {authorization: 'Bearer forged.9999999999'}});
    expect(forged.status).toBe(403);
    const expired = signDeleteToken(SECRET, sandboxId, nowSeconds - 1);
    const expiredResult = await call(handler, {method: 'DELETE', url: `/api/mov/jobs/${sandboxId}`, headers: {authorization: `Bearer ${expired}`}});
    expect(expiredResult.status).toBe(410);
  });

  it('accepts the pagehide keepalive POST body token', async () => {
    const stopSandbox = vi.fn(async () => {});
    const handler = createStopHandler('stopPost', {env: ENV, stopSandbox, now: () => nowSeconds * 1000});
    const token = signDeleteToken(SECRET, sandboxId, nowSeconds + 60);
    const ok = await call(handler, {method: 'POST', url: `/api/mov/jobs/${sandboxId}/stop`, body: {deleteToken: token}});
    expect(ok.status).toBe(200);
    expect(stopSandbox).toHaveBeenCalledWith(sandboxId);
    const badId = await call(handler, {method: 'POST', url: '/api/mov/jobs/other-id/stop', body: {deleteToken: token}});
    expect(badId.status).toBe(400);
  });
});
