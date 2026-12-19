import type {IncomingMessage, ServerResponse} from 'node:http';
import {getCloudConfig} from '../../server/cloudConfig';

export function createConfigHandler(envProvider: () => Record<string, string | undefined> = () => process.env) {
  return function handler(req: IncomingMessage, res: ServerResponse): void {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, {'Content-Type': 'application/json; charset=utf-8'});
      res.end(JSON.stringify({error: '只支持 GET 请求。'}));
      return;
    }
    const config = getCloudConfig(envProvider());
    const payload = {
      enabled: config.enabled,
      ...(config.region ? {region: config.region} : {}),
      formats: {webm: true, prores: config.enabled},
      limits: config.limits,
      ...(config.enabled ? {} : {reason: config.reason || '云端 ProRes 暂不可用'}),
    };
    const body = JSON.stringify(payload);
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Length': Buffer.byteLength(body),
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  };
}

export default createConfigHandler();
