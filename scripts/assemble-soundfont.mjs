// Reassemble public/soundfonts/MS-Basic.sf3 from GitHub-friendly chunks
// (< 25 MiB each, because GitHub's web upload rejects larger single files).
// Runs automatically before `npm run build` / `npm run dev` and on Vercel.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const partsDir = path.join(root, 'soundfont-parts');
const outFile = path.join(root, 'public', 'soundfonts', 'MS-Basic.sf3');
const EXPECTED_BYTES = 51278610;
const EXPECTED_SHA256 = '5ea2375e8bd7d8e71def1036978c1621e85b66934169b6a2744b27b9b3c2d99c';
const PART_COUNT = 4;
const MAX_GITHUB_WEB_BYTES = 25 * 1000 * 1000;
const parts = Array.from({length: PART_COUNT}, (_, index) => path.join(partsDir, `MS-Basic.sf3.part${index + 1}`));

const sha256 = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const validOutput = () => {
  if (!fs.existsSync(outFile)) return false;
  if (fs.statSync(outFile).size !== EXPECTED_BYTES) return false;
  return sha256(outFile) === EXPECTED_SHA256;
};

if (parts.every(part => fs.existsSync(part))) {
  if (validOutput()) {
    console.log(`[soundfont] public/soundfonts/MS-Basic.sf3 已就绪（${EXPECTED_BYTES} 字节，sha256 ${EXPECTED_SHA256.slice(0, 12)}…）`);
    process.exit(0);
  }
  fs.mkdirSync(path.dirname(outFile), {recursive: true});
  const fd = fs.openSync(outFile, 'w');
  const hash = crypto.createHash('sha256');
  let total = 0;
  try {
    for (const [index, part] of parts.entries()) {
      const size = fs.statSync(part).size;
      if (size <= 0 || size > MAX_GITHUB_WEB_BYTES) {
        throw new Error(`分片 ${path.basename(part)} 大小 ${size} 字节异常（应 ≤ ${MAX_GITHUB_WEB_BYTES}）`);
      }
      const buffer = fs.readFileSync(part);
      fs.writeSync(fd, buffer);
      hash.update(buffer);
      total += buffer.length;
      console.log(`[soundfont] part${index + 1}: ${size} 字节`);
    }
  } finally {
    fs.closeSync(fd);
  }
  const digest = hash.digest('hex');
  if (total !== EXPECTED_BYTES || digest !== EXPECTED_SHA256) {
    fs.rmSync(outFile, {force: true});
    throw new Error(`音源分片校验失败：得到 ${total} 字节 / sha256 ${digest}；期望 ${EXPECTED_BYTES} 字节 / ${EXPECTED_SHA256}`);
  }
  console.log(`[soundfont] 已由 ${PART_COUNT} 个分片合并生成 public/soundfonts/MS-Basic.sf3（${total} 字节，sha256 ${digest.slice(0, 12)}…）`);
  process.exit(0);
}

if (validOutput()) {
  console.warn('[soundfont] 未找到 soundfont-parts/，沿用已存在的 public/soundfonts/MS-Basic.sf3');
  process.exit(0);
}

const missing = parts.filter(part => !fs.existsSync(part)).map(part => path.basename(part));
throw new Error(`缺少音源分片：${missing.join('、')}。请确认 GitHub 仓库包含 soundfont-parts/ 下的 ${PART_COUNT} 个分片，或本地存在完整的 public/soundfonts/MS-Basic.sf3。`);
