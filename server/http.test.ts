import {Readable} from 'node:stream';
import type {IncomingMessage} from 'node:http';
import {describe, expect, it} from 'vitest';
import {parseOrigins, readJsonBody, signDeleteToken, verifyDeleteToken} from './http';

describe('readJsonBody', () => {
  it('reads JSON from a request stream', async () => {
    const req = Readable.from([Buffer.from('{"fps":30}')]) as unknown as IncomingMessage;
    await expect(readJsonBody(req)).resolves.toEqual({fps: 30});
    const empty = Readable.from([]) as unknown as IncomingMessage;
    await expect(readJsonBody(empty)).resolves.toEqual({});
    const broken = Readable.from([Buffer.from('{oops')]) as unknown as IncomingMessage;
    await expect(readJsonBody(broken)).rejects.toThrow('请求 JSON 无效');
  });

  it('accepts pre-parsed bodies provided by the Vercel Node runtime', async () => {
    const req = Object.assign(Readable.from([]), {body: {fps: 30, seconds: 5}}) as unknown as IncomingMessage;
    await expect(readJsonBody(req)).resolves.toEqual({fps: 30, seconds: 5});
    const text = Object.assign(Readable.from([]), {body: '{"fps":60}'}) as unknown as IncomingMessage;
    await expect(readJsonBody(text)).resolves.toEqual({fps: 60});
    const buffer = Object.assign(Readable.from([]), {body: Buffer.from('{"fps":30}')}) as unknown as IncomingMessage;
    await expect(readJsonBody(buffer)).resolves.toEqual({fps: 30});
  });

  it('rejects oversized stream bodies', async () => {
    const req = Readable.from([Buffer.alloc(100)]) as unknown as IncomingMessage;
    await expect(readJsonBody(req, 10)).rejects.toThrow('请求体过大');
  });
});

describe('origins and delete tokens', () => {
  it('normalizes comma-separated origins', () => {
    expect(parseOrigins(' https://a.example/ , https://b.example ')).toEqual(['https://a.example', 'https://b.example']);
    expect(parseOrigins(undefined)).toEqual([]);
  });

  it('signs and verifies delete tokens with expiry and sandbox binding', () => {
    const secret = 'k'.repeat(40);
    const token = signDeleteToken(secret, 'mov-12345678', 2000);
    expect(verifyDeleteToken(secret, 'mov-12345678', token, 1999)).toEqual({ok: true});
    expect(verifyDeleteToken(secret, 'mov-12345678', token, 2000).ok).toBe(false);
    expect(verifyDeleteToken(secret, 'mov-87654321', token, 1999).ok).toBe(false);
    expect(verifyDeleteToken('x'.repeat(40), 'mov-12345678', token, 1999).ok).toBe(false);
    expect(verifyDeleteToken(secret, 'mov-12345678', undefined, 1999)).toMatchObject({ok: false, status: 401});
  });
});
