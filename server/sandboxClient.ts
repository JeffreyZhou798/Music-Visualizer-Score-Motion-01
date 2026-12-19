import {Sandbox} from '@vercel/sandbox';

export type CreateJobSandboxOptions = {
  name: string;
  ports: number[];
  timeout: number;
  persistent: boolean;
  env: Record<string, string>;
  tags: Record<string, string>;
};

export type JobSandbox = {
  name: string;
  domain(port: number): string;
  writeFiles(files: Array<{path: string; content: string | Uint8Array}>): Promise<void>;
  runCommand(params: {
    cmd: string;
    args?: string[];
    sudo?: boolean;
    detached?: boolean;
    env?: Record<string, string>;
    timeoutMs?: number;
  }): Promise<{
    exitCode: number;
    stdout(): Promise<string>;
    stderr(): Promise<string>;
  }>;
  stop(): Promise<unknown>;
};

export type SandboxOps = {
  create(options: CreateJobSandboxOptions): Promise<JobSandbox>;
  stopByName(name: string): Promise<void>;
  countActive(namePrefix: string): Promise<number>;
};

const ACTIVE_STATUSES = new Set(['pending', 'running']);

export const defaultSandboxOps: SandboxOps = {
  async create(options) {
    const sandbox = await Sandbox.create(options);
    return sandbox as unknown as JobSandbox;
  },
  async stopByName(name) {
    const sandbox = await Sandbox.get({name, resume: false});
    await sandbox.stop();
  },
  async countActive(namePrefix) {
    let count = 0;
    const result = await Sandbox.list();
    for await (const sandbox of result) {
      if (sandbox.name.startsWith(namePrefix) && ACTIVE_STATUSES.has(sandbox.status)) count += 1;
    }
    return count;
  },
};
