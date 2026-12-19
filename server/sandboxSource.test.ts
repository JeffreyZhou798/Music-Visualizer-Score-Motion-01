import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';
import {SANDBOX_SERVER_SOURCE} from './sandboxSource';

describe('embedded sandbox server source', () => {
  it('stays byte-identical to server/sandbox/server.mjs', () => {
    const file = readFileSync(fileURLToPath(new URL('./sandbox/server.mjs', import.meta.url)), 'utf8');
    expect(SANDBOX_SERVER_SOURCE).toBe(file);
  });

  it('contains the job server entry points used by jobsHandler', () => {
    expect(SANDBOX_SERVER_SOURCE).toContain('export function createJobServer');
    expect(SANDBOX_SERVER_SOURCE).toContain('fileSent');
    expect(SANDBOX_SERVER_SOURCE).toContain('MOV_JOB_TOKEN');
  });
});
