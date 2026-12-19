import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  ChunkUploadError,
  convertTransparentProRes,
  installProResUnloadCleanup,
  loadTransparentExportPlan,
  parseTransparentExportPlan,
  refreshTransparentExportPlan,
  requestTransparentExportPlan,
  resetTransparentExportPlanForTests,
  uploadCapture,
} from './transparentExport';

const validLimits = {
  fps: [30, 60],
  maxWidth: 1920,
  maxHeight: 1080,
  maxSecondsByFps: {30: 300, 60: 180},
  maxInputBytes: 629145600,
  maxOutputBytes: 8589934592,
  estimatedBytesPerSecond: {30: 20700000, 60: 41400000},
};

const validConfig = {
  enabled: true,
  region: 'iad1',
  formats: {webm: true, prores: true},
  limits: validLimits,
};

function jsonResponse(data: unknown, init: {ok?: boolean; status?: number} = {}) {
  return {
    ok: init.ok ?? true,
    status: init.status ?? 200,
    headers: {get: (name: string) => name.toLowerCase() === 'content-type' ? 'application/json; charset=utf-8' : null},
    json: async () => data,
  } as unknown as Response;
}

beforeEach(() => resetTransparentExportPlanForTests());
afterEach(() => vi.unstubAllGlobals());

describe('parseTransparentExportPlan', () => {
  it('accepts a complete enabled plan', () => {
    const plan = parseTransparentExportPlan(validConfig);
    expect(plan.formats).toEqual({webm: true, prores: true});
    expect(plan.enabled).toBe(true);
    expect(plan.reason).toBeUndefined();
    expect(plan.limits.maxSecondsByFps).toEqual({30: 300, 60: 180});
  });

  it('keeps ProRes explicitly unavailable with its reason', () => {
    const plan = parseTransparentExportPlan({...validConfig, enabled: false, formats: {webm: true, prores: false}, reason: '云端 ProRes 未开启'});
    expect(plan.formats).toEqual({webm: true, prores: false});
    expect(plan.reason).toBe('云端 ProRes 未开启');
  });

  it('rejects malformed limits instead of pretending ProRes is usable', () => {
    const plan = parseTransparentExportPlan({...validConfig, limits: {...validLimits, maxOutputBytes: 'many'}});
    expect(plan.formats.prores).toBe(false);
    expect(plan.reason).toContain('格式无效');
  });
});

describe('plan loading', () => {
  it('treats an HTML 200 response as unavailable with a visible reason', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ok: true, status: 200, headers: {get: () => 'text/html; charset=utf-8'}, json: async () => ({})}));
    const plan = await requestTransparentExportPlan();
    expect(plan.formats.webm).toBe(true);
    expect(plan.formats.prores).toBe(false);
    expect(plan.reason).toContain('无法读取云端转码配置');
  });

  it('treats a network error as unavailable with a visible reason', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    const plan = await requestTransparentExportPlan();
    expect(plan.formats.prores).toBe(false);
    expect(plan.reason).toContain('无法读取云端转码配置');
  });

  it('caches the plan and refreshes on demand', async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse(validConfig));
    vi.stubGlobal('fetch', fetch);
    const first = await loadTransparentExportPlan();
    const second = await loadTransparentExportPlan();
    expect(first).toBe(second);
    expect(fetch).toHaveBeenCalledTimes(1);
    await refreshTransparentExportPlan();
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe('uploadCapture', () => {
  it('uploads sequential chunks and marks only the final chunk', async () => {
    const blob = new Blob(['abcdefghij']);
    const sent: Array<{index: number; last: boolean; text: string}> = [];
    const progress: number[] = [];
    const result = await uploadCapture(blob, async (index, chunk, last) => {
      sent.push({index, last, text: await chunk.text()});
    }, value => progress.push(value), new AbortController().signal, {initialChunkBytes: 4, minChunkBytes: 2});
    expect(sent).toEqual([
      {index: 0, last: false, text: 'abcd'},
      {index: 1, last: false, text: 'efgh'},
      {index: 2, last: true, text: 'ij'},
    ]);
    expect(result.chunks).toBe(3);
    expect(progress.at(-1)).toBe(1);
  });

  it('halves the chunk size on 413 and retries the same index idempotently', async () => {
    const blob = new Blob(['abcdefghij']);
    const byIndex = new Map<number, string>();
    const attempts: Array<{index: number; size: number}> = [];
    const result = await uploadCapture(blob, async (index, chunk) => {
      attempts.push({index, size: chunk.size});
      if (chunk.size > 4) throw new ChunkUploadError('payload too large', {status: 413, payloadTooLarge: true});
      byIndex.set(index, await chunk.text());
    }, () => {}, new AbortController().signal, {initialChunkBytes: 8, minChunkBytes: 2});
    expect(attempts.slice(0, 2)).toEqual([{index: 0, size: 8}, {index: 0, size: 4}]);
    expect(result.chunkBytes).toBe(4);
    expect([...byIndex.keys()].sort((a, b) => a - b).map(key => byIndex.get(key)).join('')).toBe('abcdefghij');
  });
});

describe('convertTransparentProRes', () => {
  it('creates a job, uploads, polls progress and returns a direct download URL', async () => {
    let statusCalls = 0;
    const calls: Array<{url: string; init?: RequestInit}> = [];
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({url, init});
      if (url === '/api/mov/config') return jsonResponse(validConfig);
      if (url === '/api/mov/jobs') return jsonResponse({sandboxId: 'mov-1', token: 'tok', deleteToken: 'del', baseUrl: 'https://sb.example'}, {status: 201});
      if (url.startsWith('https://sb.example/capture/')) return jsonResponse({ok: true});
      if (url.startsWith('https://sb.example/encode')) return jsonResponse({state: 'encoding'}, {status: 202});
      if (url === 'https://sb.example/status') {
        statusCalls += 1;
        if (statusCalls === 1) return jsonResponse({state: 'encoding', seconds: 2});
        if (statusCalls === 2) return jsonResponse({state: 'ready', seconds: 5, bytes: 4096, fileSent: false, probe: {codecName: 'prores', profile: 'Profile 4', pixFmt: 'yuva444p10le', alphaMin: 0, alphaMax: 255}});
        return jsonResponse({state: 'ready', seconds: 5, bytes: 4096, fileSent: true, probe: {codecName: 'prores', profile: 'Profile 4', pixFmt: 'yuva444p10le', alphaMin: 0, alphaMax: 255}});
      }
      if (url.startsWith('/api/mov/jobs/mov-1')) return jsonResponse({stopped: true});
      return jsonResponse({error: 'unexpected ' + url}, {ok: false, status: 500});
    });
    vi.stubGlobal('fetch', fetch);
    await loadTransparentExportPlan();
    const messages: string[] = [];
    const output = await convertTransparentProRes(
      new Blob(['capture-bytes']),
      {fps: 30, width: 1920, height: 1080, seconds: 5, pollIntervalMs: 0, downloadPollIntervalMs: 0, downloadTimeoutMs: 1000},
      '透明乐谱.mov',
      new AbortController().signal,
      message => messages.push(message),
    );
    expect(output.bytes).toBe(4096);
    expect(output.probe?.pixFmt).toBe('yuva444p10le');
    expect(output.probe?.alphaMin).toBe(0);
    expect(output.url).toBe('https://sb.example/file?token=tok&name=%E9%80%8F%E6%98%8E%E4%B9%90%E8%B0%B1.mov');
    expect(messages.some(message => message.includes('上传'))).toBe(true);
    expect(messages.some(message => message.includes('已处理 2 秒'))).toBe(true);
    expect(messages.some(message => message.includes('正在下载 MOV'))).toBe(true);
    const capture = calls.find(call => call.url.startsWith('https://sb.example/capture/'))!;
    expect((capture.init?.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    // Ready must not stop the sandbox before the browser has fetched the file.
    expect(calls.some(call => call.url === '/api/mov/jobs/mov-1' && call.init?.method === 'DELETE')).toBe(false);
    await output.waitForDownload();
    expect(calls.some(call => call.url === '/api/mov/jobs/mov-1' && call.init?.method === 'DELETE')).toBe(true);
  });

  it('keeps the sandbox alive during a slow download until fileSent becomes true', async () => {
    let statusCalls = 0;
    const events: string[] = [];
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/mov/config') return jsonResponse(validConfig);
      if (url === '/api/mov/jobs') return jsonResponse({sandboxId: 'mov-slow', token: 'tok', deleteToken: 'del', baseUrl: 'https://sb.example'}, {status: 201});
      if (url.startsWith('https://sb.example/capture/')) return jsonResponse({ok: true});
      if (url.startsWith('https://sb.example/encode')) return jsonResponse({state: 'encoding'}, {status: 202});
      if (url === 'https://sb.example/status') {
        statusCalls += 1;
        if (statusCalls === 1) return jsonResponse({state: 'encoding', seconds: 1});
        if (statusCalls === 2) return jsonResponse({state: 'ready', bytes: 2048, fileSent: false});
        if (statusCalls === 3) return jsonResponse({state: 'ready', bytes: 2048, fileSent: false});
        events.push('fileSent');
        return jsonResponse({state: 'ready', bytes: 2048, fileSent: true});
      }
      if (url === '/api/mov/jobs/mov-slow') { events.push('delete'); return jsonResponse({stopped: true}); }
      return jsonResponse({error: 'unexpected ' + url}, {ok: false, status: 500});
    });
    vi.stubGlobal('fetch', fetch);
    await loadTransparentExportPlan();
    const output = await convertTransparentProRes(
      new Blob(['capture']),
      {fps: 30, width: 1920, height: 1080, seconds: 60, pollIntervalMs: 0, downloadPollIntervalMs: 1, downloadTimeoutMs: 5000},
      'slow.mov',
      new AbortController().signal,
      () => {},
    );
    expect(events).toEqual([]);
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(events).toEqual([]);
    await output.waitForDownload();
    expect(events).toEqual(['fileSent', 'delete']);
  });

  it('stops an uploading/transcoding job on pagehide, but skips a job that is already downloading', async () => {
    const listeners: Record<string, Array<() => void>> = {};
    vi.stubGlobal('window', {
      addEventListener: (type: string, listener: () => void) => { (listeners[type] ||= []).push(listener); },
      removeEventListener: (type: string, listener: () => void) => { listeners[type] = (listeners[type] || []).filter(item => item !== listener); },
    });
    const firePageHide = () => { for (const listener of listeners.pagehide || []) listener(); };
    const makeFetch = (sandboxId: string) => {
      const stopCalls: Array<{url: string; init?: RequestInit}> = [];
      const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === '/api/mov/config') return jsonResponse(validConfig);
        if (url === '/api/mov/jobs') return jsonResponse({sandboxId, token: 'tok', deleteToken: 'del', baseUrl: 'https://sb.example'}, {status: 201});
        if (url.startsWith('https://sb.example/capture/')) return jsonResponse({ok: true});
        if (url.startsWith('https://sb.example/encode')) return jsonResponse({state: 'encoding'}, {status: 202});
        if (url === 'https://sb.example/status') return jsonResponse({state: 'ready', bytes: 2048, fileSent: true});
        if (url.endsWith('/stop')) { stopCalls.push({url, init}); return jsonResponse({stopped: true}); }
        if (url.startsWith('/api/mov/jobs/')) return jsonResponse({stopped: true});
        return jsonResponse({error: 'unexpected ' + url}, {ok: false, status: 500});
      });
      return {fetch, stopCalls};
    };

    // 1) Before waitForDownload starts, pagehide must stop the sandbox.
    const first = makeFetch('mov-page-up');
    vi.stubGlobal('fetch', first.fetch);
    await loadTransparentExportPlan();
    const uploadingOutput = await convertTransparentProRes(
      new Blob(['capture']),
      {fps: 30, width: 1920, height: 1080, seconds: 5, pollIntervalMs: 0, downloadPollIntervalMs: 0, downloadTimeoutMs: 1000},
      'a.mov', new AbortController().signal, () => {},
    );
    const uninstall = installProResUnloadCleanup();
    try {
      firePageHide();
      expect(first.stopCalls).toHaveLength(1);
      expect(first.stopCalls[0].url).toBe('/api/mov/jobs/mov-page-up/stop');
      expect(first.stopCalls[0].init?.keepalive).toBe(true);
      expect(String(first.stopCalls[0].init?.body)).toContain('"deleteToken":"del"');
      await uploadingOutput.waitForDownload();
    } finally {
      uninstall();
    }

    // 2) While waitForDownload is polling, pagehide must NOT stop the sandbox.
    const second = makeFetch('mov-page-dl');
    vi.stubGlobal('fetch', second.fetch);
    const downloadingOutput = await convertTransparentProRes(
      new Blob(['capture']),
      {fps: 30, width: 1920, height: 1080, seconds: 5, pollIntervalMs: 0, downloadPollIntervalMs: 0, downloadTimeoutMs: 1000},
      'b.mov', new AbortController().signal, () => {},
    );
    const uninstallSecond = installProResUnloadCleanup();
    try {
      const waiting = downloadingOutput.waitForDownload();
      firePageHide();
      expect(second.stopCalls).toHaveLength(0);
      await waiting;
      const deleteCall = second.fetch.mock.calls.find(call => String(call[0]) === '/api/mov/jobs/mov-page-dl');
      expect(deleteCall).toBeTruthy();
    } finally {
      uninstallSecond();
    }
  });

  it('surfaces the server reason when job creation is unavailable', async () => {
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/mov/config') return jsonResponse(validConfig);
      return jsonResponse({error: '云端沙箱暂不可用'}, {ok: false, status: 503});
    });
    vi.stubGlobal('fetch', fetch);
    await loadTransparentExportPlan();
    await expect(convertTransparentProRes(
      new Blob(['capture']),
      {fps: 30, width: 1920, height: 1080, seconds: 5},
      'x.mov',
      new AbortController().signal,
      () => {},
    )).rejects.toThrow('云端沙箱暂不可用');
  });

  it('reports a status error and cleans up the sandbox', async () => {
    const calls: string[] = [];
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push(`${init?.method || 'GET'} ${url}`);
      if (url === '/api/mov/config') return jsonResponse(validConfig);
      if (url === '/api/mov/jobs') return jsonResponse({sandboxId: 'mov-2', token: 'tok', deleteToken: 'del', baseUrl: 'https://sb.example'}, {status: 201});
      if (url.startsWith('https://sb.example/capture/')) return jsonResponse({ok: true});
      if (url.startsWith('https://sb.example/encode')) return jsonResponse({state: 'encoding'}, {status: 202});
      if (url === 'https://sb.example/status') return jsonResponse({state: 'error', error: 'FFmpeg 转码失败'});
      if (url === 'https://sb.example/cancel') return jsonResponse({canceled: true});
      if (url === '/api/mov/jobs/mov-2') return jsonResponse({stopped: true});
      return jsonResponse({error: 'unexpected'}, {ok: false, status: 500});
    });
    vi.stubGlobal('fetch', fetch);
    await loadTransparentExportPlan();
    await expect(convertTransparentProRes(
      new Blob(['capture']),
      {fps: 30, width: 1920, height: 1080, seconds: 5, pollIntervalMs: 0},
      'x.mov',
      new AbortController().signal,
      () => {},
    )).rejects.toThrow('FFmpeg 转码失败');
    expect(calls).toContain('POST https://sb.example/cancel');
    expect(calls).toContain('DELETE /api/mov/jobs/mov-2');
  });
});
