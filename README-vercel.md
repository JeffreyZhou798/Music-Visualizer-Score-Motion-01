# score-motion-workbench · Vercel 在线版

本目录是 `score-motion-workbench` 的 Vercel 部署版本：保留原项目的乐谱导入、Verovio 排版、3D/微光舞台、采样音源演奏、参数面板、示例库、背景图、普通 MP4/WebM 录制与透明 PNG；透明视频提供两种方式：

- **透明 WebM（VP9 Alpha）**：浏览器本地录制并直接下载，默认格式，无时长限制，不经过云端。
- **透明 ProRes 4444 MOV**：由 Vercel Sandbox 内的 FFmpeg 生成（Cloud ProRes，默认关闭，需要显式开启），受 1080p、时长、输出大小与 Hobby 流量额度限制。
- 透明 HEVC MOV 与 4K ProRes 仅本地版提供，在线版界面不提供。

完整方案见本地同级目录的 `../score-motion-workbench改造方案workbuddy01.md`（不随本仓库上传）；部署操作步骤见该方案末尾“手动部署到 Vercel（GitHub → Vercel）操作步骤与注意事项”及本文下方说明。

## 本地开发与验证

要求 Node.js >= 22.19.0（`@vercel/sandbox@5.4.1` 的 engines 要求；Vercel 构建请选 Node 22.x 最新版；本机系统终端与 WorkBuddy 工具环境均满足）。

```bash
npm install        # 仅新增 @vercel/sandbox，删除 puppeteer-core
npm run build      # 合并 soundfont-parts/ 音源分片，再 tsc -b && vite build
npm test -- --run  # Vitest（src 与 server 纯函数 / 处理器）
npm run test:server # node --test（Sandbox 作业服务状态机）
npm run preview    # 本地预览 dist（没有 /api，ProRes 会显示不可用原因，WebM 正常）
npm run dev        # Vite 开发服务器（同上，无 /api）
```

> 维护提示：`server/sandbox/server.mjs` 是沙箱作业服务的源码；`server/sandboxSource.ts` 是为 Vercel 函数打包自动生成的内嵌副本。修改 `server.mjs` 后必须在本地同步生成副本（动画乐谱项目下执行 `node 记录日志脚本程序/脚本/同步沙箱脚本源码.mjs`，或手工同步两份），否则 `server/sandboxSource.test.ts` 会失败。

本地 `vite preview` / `vite dev` 不提供 `/api/mov/*` 函数，页面会把 ProRes 置灰并显示“无法读取云端转码配置”；这属于预期行为。云端 ProRes 只能在部署到 Vercel 并配置环境变量后验证。

### 采样音源分片（GitHub 网页上传友好）

`public/soundfonts/MS-Basic.sf3` 为 51,278,610 字节（约 48.9 MiB），超过 **GitHub 网页拖拽上传的 25 MiB 单文件上限**。因此仓库改为保存 4 个分片（`soundfont-parts/MS-Basic.sf3.part1`–`part4`，前三个各 16 MiB，第四个约 0.9 MiB，均低于 25 MB），并附 `scripts/assemble-soundfont.mjs`：

- `npm run build`、`npm run dev` 与 Vercel 构建都会先运行该脚本，把 4 个分片按顺序合并成 `public/soundfonts/MS-Basic.sf3`，并校验总字节数 **51,278,610** 与 SHA-256 `5ea2375e8bd7d8e71def1036978c1621e85b66934169b6a2744b27b9b3c2d99c`；校验失败会直接让构建失败并提示缺失/损坏的分片；
- `public/soundfonts/MS-Basic.sf3` 已写入 `.gitignore`，**不要通过网页上传它**；如果本地跑过构建，可先用 `npm run setup:soundfont` 验证，或在手动上传前删除/跳过 `public/soundfonts/MS-Basic.sf3`；
- 本地没有 Git、只会在 GitHub 网页拖拽上传时：分别上传 `soundfont-parts/`（4 个分片）、`scripts/assemble-soundfont.mjs`，以及更新后的 `package.json`、`.gitignore`、`README-vercel.md`；不要上传 `node_modules/`、`dist/`、`tsconfig.tsbuildinfo` 和生成的 `MS-Basic.sf3`。

## 环境变量（Vercel 项目设置）

| 变量 | 必填 | 说明 | 默认/示例 |
| --- | --- | --- | --- |
| `MOV_CLOUD_ENABLED` | 是（启用 ProRes 时） | 云端 ProRes 总开关，必须显式设为 `true` | 未设置按 `false` |
| `MOV_JOB_SECRET` | 是 | `deleteToken` 的 HMAC 密钥，至少 32 字符随机值 | 用密码管理器生成 |
| `PUBLIC_SITE_ORIGIN` | 是 | 允许调用云端接口与 Sandbox 的站点 Origin（逗号分隔多个） | `https://你的域名.vercel.app` |
| `MOV_MAX_SECONDS_30` / `MOV_MAX_SECONDS_60` | 否 | 分帧率时长上限（秒） | `300` / `180` |
| `MOV_MAX_INPUT_BYTES` | 否 | 单作业输入上限 | `629145600`（600 MiB） |
| `MOV_MAX_OUTPUT_BYTES` | 否 | 单作业输出上限 | `8589934592`（8 GiB） |
| `MOV_MAX_CONCURRENT` | 否 | 并发作业软上限 | `2` |

缺少 `MOV_JOB_SECRET` 或 `PUBLIC_SITE_ORIGIN` 时，`/api/mov/config` 会如实返回 `formats.prores: false` 与原因，不会抛 500。

## 限额与定位（Hobby）

- 云端 ProRes：仅 1080p；30 fps ≤ 300 秒、60 fps ≤ 180 秒；输出 ≤ 8 GiB；输入 ≤ 600 MiB。
- 1080p 实测码率约 20.7 MB/s（30 fps，约 1.24 GB/分钟）；60 fps 按 41.4 MB/s 估算。
- Hobby 的 Sandbox Data Transfer 为 20 GB/月：1080p30 30 秒约 0.65 GB（约 30 次），3 分钟约 3.9 GB（约 5 次）。超限后 Sandbox 创建会暂停到下一周期；需要高频使用请升级 Vercel Pro 或使用本地版。
- 第一版不做快照，每个作业在 Sandbox 内现场 `apt-get install -y ffmpeg`（首次准备约 30–60 秒；函数内各步骤超时合计 260 秒，低于 300 秒上限）；会话超时 45 分钟。
- 下载生命周期：`/status` 在整份 `out.mov` 通过单次 200 或累计 Range 全部发送完成（`res.finish` 覆盖整个文件）后把 `fileSent` 置为 `true`；客户端轮询到 `fileSent: true` 才调用删除接口停止 Sandbox（轮询上限 44 分钟，真正上限是 45 分钟 Sandbox TTL）。不会在下载尚未完成时按固定 60 秒关停；服务端 `fileSent` 后约 60 秒退出作业进程作为补充。页面关闭时：上传/转码阶段立即停止；下载阶段跳过停止，避免打断 Chrome 后台下载，由 45 分钟 TTL 清理。
- Sandbox 的作业服务监听端口 8080，所有接口通过每作业 32 字节随机 token（`Authorization: Bearer`；仅 `/file` 下载可用查询参数）保护；`DELETE /api/mov/jobs/:id` 与 `POST /api/mov/jobs/:id/stop` 校验 HMAC `deleteToken`。

## 目录结构

```text
api/mov/config.ts                 GET 能力/限额/reason
api/mov/jobs.ts                   POST 创建 Sandbox 作业
api/mov/jobs/[sandboxId].ts       DELETE 停止（deleteToken）
api/mov/jobs/[sandboxId]/stop.ts  POST 页面关闭时停止（上传/转码阶段；下载阶段跳过，body deleteToken）
server/ffmpeg.ts                  FFmpeg 参数与输出解析纯函数
server/limits.ts                  前后端共用限额
server/cloudConfig.ts             环境变量解析
server/http.ts                    JSON、Origin、HMAC 工具
server/jobsHandler.ts             创建作业处理器（可注入依赖测试）
server/stopHandler.ts             停止作业处理器
server/sandboxClient.ts           @vercel/sandbox 适配
server/sandbox/server.mjs         Sandbox 内运行的 HTTP 作业服务（无外部依赖）
server/sandbox/server.test.mjs    node:test（注入假 spawn）
src/transparentExport.ts          能力计划、上传状态机、ProRes 转换
src/recordingLimits.ts            录制前预检
src/App.tsx / videoRecorder.ts / types.ts / ensembleAudio.ts / styles.css  已按方案改造
public/                           soundfonts（LICENSE/README；MS-Basic.sf3 由分片生成）/ backgrounds / notices / examples
soundfont-parts/                  MS-Basic.sf3 的 4 个分片（每个 <25 MB，适配 GitHub 网页上传）
scripts/assemble-soundfont.mjs    合并并校验音源分片（build/dev 自动执行）
docs/                             在线版使用说明（不进构建）
```

## 部署后必须确认的事项（记录到发布验收）

1. `/api/mov/config` 返回 JSON（`Cache-Control: no-store`）；未知路径返回 404，不存在 SPA 重写。
2. `MOV_CLOUD_ENABLED` 未开启时页面 ProRes 置灰并显示原因，WebM 正常。
3. 开启后 1080p30 / 30 秒真实作业：创建环境、分片上传、进度、下载、`/status.probe`（`pixFmt=yuva444p10le`，alpha 0–255）；下载完成后 `/status.fileSent` 为 `true` 且 Sandbox 停止。
4. `.vercel.run` 代理是否接受 8 MiB 分片（客户端遇 413/网络拒绝会自动减半重试；记录实际分片大小）。
5. 默认镜像自带 Node 与 `apt-get`；ffmpeg 含 `prores_ks` 与 `libvpx-vp9`（作业创建时自检失败会返回具体缺失项）。
6. OIDC 是否默认可用；失败时 `/api/mov/config` 仍正常，`/api/mov/jobs` 返回可读原因。
7. 取消/关闭页面后 Sandbox 是否停止、无残留；45 分钟 TTL 兜底。
8. 记录 30 秒与 3 分钟作业的耗时、下载速率、Hobby 控制台计量。

## 已知限制

- 在线版不提供 HEVC 透明 MOV、4K ProRes；需要时使用本地版。
- 示例库绑定浏览器与域名，不支持导出；换域名需要重新导入原始 XML / MIDI / MP3。
- Google Fonts 保留在线加载；网络不可达时回退系统字体，不影响功能。
- 透明 WebM 依赖浏览器 MediaRecorder VP9 Alpha（Chrome / Edge）。
- 公开站点请按需启用 Vercel Deployment Protection 或平台限流，并妥善保管 `MOV_JOB_SECRET`。

## 许可与声明

与原项目保持一致：非商业使用；第三方组件、音源、字体遵循各自许可（见 `public/soundfonts/LICENSE.md`、`public/notices/ui-moments.txt` 与原项目文档）。
