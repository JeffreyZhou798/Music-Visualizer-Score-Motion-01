<div align="center">


# 🎼 音乐可视化 · Music Visualizer

### 让每一份乐谱，在三维空间里“跳”起来

[![在线体验](https://img.shields.io/badge/%E2%96%B6%20%E5%9C%A8%E7%BA%BF%E4%BD%93%E9%AA%8C-score--motion--01.vercel.app-111111?style=for-the-badge)](https://score-motion-01.vercel.app/)
[![Vite](https://img.shields.io/badge/Vite-7-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![Three.js](https://img.shields.io/badge/Three.js-0.180-000000?logo=three.js&logoColor=white)](https://threejs.org/)
[![Vercel](https://img.shields.io/badge/Deploy-Vercel-000000?logo=vercel&logoColor=white)](https://vercel.com/)

**把一份 MusicXML 曲谱，变成一场会发光、会呼吸、会跳舞的 3D 视听演出。**

无需安装软件，打开浏览器就能生成乐谱动画与演奏声音，并可导出 MP4、透明 WebM / PNG 与云端 ProRes 透明 MOV。

**👉 [立即在线体验](https://score-motion-01.vercel.app/)** · [5 步上手](#-5-步上手) · [English Version](#english-version)

</div>

---

## ✨ 这是什么？

**音乐可视化（Music Visualizer）** 是一个运行在浏览器里的 3D 乐谱动画工作台。

上传一份 **MusicXML / MXL** 曲谱（可选再添加 MIDI 或 MP3 演奏音频），它会自动完成：

- **读懂乐谱**：解析 MusicXML / MXL，用 Verovio 精准排版出每一页谱面；
- **自动生成演奏**：不需要 MP3 也能用内置采样音源演奏，或贴合你提供的 MP3 / MIDI 时间轴；
- **把乐谱变成 3D 动画**：音符、谱线、小球在三维空间中起伏、弹跳、流动、发光；
- **一键录制导出**：普通视频、透明背景视频、透明 PNG，直接用于短视频、课件与后期合成。

它不只是一段代码，更是一套为 **音乐教育、乐谱讲解、短视频创作与舞台视觉** 准备的创作工具。

> 💡 灵感与原始作品来自小红书创作者 **一只晓風**，本仓库是面向 Vercel 的部署与工程化改造版，详见文末 [致谢与来源](#-致谢与来源)。

---

## 🎬 为什么值得一试？

| 亮点                       | 你能得到什么                                                 |
| -------------------------- | ------------------------------------------------------------ |
| 🎼 **真正的乐谱驱动**       | 不是随机粒子，而是按 MusicXML 的音符、节拍、声部、符杠、歌词真实排版并生成动画 |
| 🎹 **上传曲谱，自带声音**   | 内置采样音源（`MS-Basic.sf3`），没有 MP3 也能播放完整演奏；也支持 MP3 / MIDI 同步 |
| 🌌 **四种画面模式**         | 原版画面、微光琴谱、绿幕、无背景，一键切换不同风格与用途     |
| 🎛 **细致到每个音符的参数** | 蛇形折返 / 传统排列、声部配色、镜头远近、俯仰与旋转、粒子、辉光、跳跃、回弹、尾迹、落地涟漪…… |
| 🎥 **为创作者准备的导出**   | 1080p / 4K 与 30–120 fps 普通视频、透明 WebM（VP9 Alpha）、透明 PNG，以及可选的云端 ProRes 4444 透明 MOV |
| 🖼 **示例库与背景图**       | 当前设置、背景图可记忆在浏览器；示例库保存作品，随时切换回顾 |
| 🚀 **零安装、即开即用**     | 线上版无需 Node.js、FFmpeg 或本地启动器，Chrome / Edge 打开即用 |
| 🔒 **默认本地处理**         | 普通预览、常规录制、透明 WebM 与透明 PNG 全部在浏览器本地完成，不上传素材 |

---

## 🚀 在线体验

### 👉 [https://score-motion-01.vercel.app/](https://score-motion-01.vercel.app/)

第一次打开可以先用站内试用素材：

- [practice.musicxml](https://score-motion-01.vercel.app/examples/practice.musicxml) — 曲谱（必选，2 行谱表小样例）
- [practice.mid](https://score-motion-01.vercel.app/examples/practice.mid) — 可选 MIDI
- [practice.mxl](https://score-motion-01.vercel.app/examples/practice.mxl) — 可选压缩曲谱

> 建议使用桌面版新版 **Chrome / Edge**。首次生成动画需要加载约 49 MB 的采样音源，请保持联网稍候。

---

## 🧭 5 步上手

1. **准备文件**：一份 MusicXML / MXL 曲谱即可；可选添加同版本的 MIDI 或 MP3。
2. **打开站点**：进入 [score-motion-01.vercel.app](https://score-motion-01.vercel.app/)，无需安装任何软件。
3. **导入曲谱**：在右侧「导入」区域选择曲谱（或直接把文件拖进预览区）。
4. **生成与预览**：点击 **「生成动画」→「播放」**，第一次用默认设置就好。
5. **录制导出**：底部选择清晰度与帧率，点击 **「开始录制」**；完成后在浏览器下载列表中找到视频。

### 无背景透明视频怎么选？

| 格式                        | 特点                                                         | 适合                       |
| --------------------------- | ------------------------------------------------------------ | -------------------------- |
| **透明 WebM（VP9 Alpha）**  | 浏览器本地直接录制下载，无时长限制，不经过云端（默认）       | 日常透明叠加素材、快速导出 |
| **ProRes 4444 MOV（云端）** | 由云端 FFmpeg 生成，标准 `.mov` 容器；仅支持 1080p，30 fps ≤ 5 分钟 / 60 fps ≤ 3 分钟，单次输出 ≤ 8 GiB；需站点开启云端功能并受流量额度限制 | 需要 `.mov` 的剪辑流程     |
| **HEVC MOV / 4K ProRes**    | 依赖 macOS 硬件编码 / 本地 FFmpeg，仅本地版提供              | 本地 macOS 桌面版          |

> 透明视频中的棋盘格只用于预览，不会进入导出文件。云端 ProRes 若未开启、额度用尽或暂不可用，界面会明确显示原因，透明 WebM 始终可用。

---

## 🎛 功能细节

### 画面模式

| 模式         | 说明                                                         |
| ------------ | ------------------------------------------------------------ |
| **原版画面** | 带谱纸的经典乐谱动画，可搭配多种谱纸风格与动效               |
| **微光琴谱** | 透明发光小球、光晕与景深虚化，可调小球外观、运动与镜头       |
| **绿幕**     | 纯绿背景，方便后期抠像与合成                                 |
| **无背景**   | 只保留谱线、音符与小球，可录制透明 WebM / ProRes MOV，或保存透明 PNG |

### 可调节内容（节选）

- 🎵 **谱面**：蛇形折返 / 传统单向排列、谱纸颜色（灰紫 / 象牙白 / 自然白 / 浅灰）
- 🎨 **色彩**：声部颜色、谱线与音符颜色、随音高变色
- 🎥 **镜头**：远近、俯视角度、画面旋转、换行镜头与换行方式
- ✨ **动效**：粒子效果（星尘、光带、乐符、极光、烟花、水墨等）、跳跃风格、辉光、远近视差虚化、柔和光晕
- 🏀 **小球**：大小、光的强度、弹跳幅度、长音回弹速度、尾迹分叉、待机光环、落地涟漪
- 🔊 **声音同步**：预览速度、画面时间偏移（同步校准）、MIDI 音轨与 MP3 演奏
- 🖼 **背景**：微光琴谱可上传 JPG / PNG / WebP 背景图，等比例铺满并支持压暗调节
- 💾 **记忆**：参数设置、背景图、示例库保存在当前浏览器；同一浏览器再次打开可继续使用

---

## 🛠 技术栈与架构

- **前端**：React 19 + TypeScript + Vite 7
- **3D 渲染**：Three.js
- **乐谱排版**：Verovio 6（WASM，浏览器本地完成 MusicXML 排版）
- **音乐与音源**：`@tonejs/midi`、`spessasynth_lib`、`.sf3` 采样音源
- **云端能力（可选）**：Vercel Functions + `@vercel/sandbox`（Linux 微虚拟机内的 FFmpeg，生成 ProRes 4444 透明 MOV）
- **部署**：Vercel 静态站点 + Serverless Functions

```text
浏览器（Chrome / Edge）
 ├─ 导入 MusicXML / MIDI / MP3
 ├─ Verovio 排版 → Three.js 3D 舞台 → Web Audio 演奏
 ├─ 本地录制：普通 MP4 / WebM、透明 WebM、透明 PNG
 └─ 可选云端 ProRes：/api/mov/config → 创建 Sandbox → 分片直传 → FFmpeg → 下载 → 自动停止
```

### 关于采样音源分片（GitHub 网页上传友好）

`public/soundfonts/MS-Basic.sf3` 约 48.9 MiB，超过 GitHub 网页“拖拽上传”单文件 25 MB 上限。仓库因此保存 4 个分片（`soundfont-parts/MS-Basic.sf3.part1`–`part4`，均小于 17 MB），并在 `npm run build` / `npm run dev` / Vercel 构建时由 `scripts/assemble-soundfont.mjs` 自动合并并校验 SHA-256。**不要手动上传生成的 `public/soundfonts/MS-Basic.sf3`**。

---

## 💻 本地开发与部署

要求 **Node.js ≥ 22.19.0**（Vercel 构建建议选 Node 22.x 最新版）。

```bash
npm install          # 安装依赖
npm run dev          # 本地开发（自动合并音源分片）
npm run build        # 合并音源分片 + TypeScript 检查 + Vite 构建
npm test -- --run    # Vitest 单元测试
npm run test:server  # Sandbox 作业服务状态机测试（node:test）
npm run preview      # 预览构建产物
```

### Vercel 环境变量（启用云端 ProRes 时需要）

| 变量                                           | 说明                                                         |
| ---------------------------------------------- | ------------------------------------------------------------ |
| `PUBLIC_SITE_ORIGIN`                           | 站点生产 Origin，例如 `https://score-motion-01.vercel.app`（不带结尾 `/`，多个用逗号分隔） |
| `MOV_JOB_SECRET`                               | 至少 32 字符（建议 48 位）的随机密钥，用于签名停止作业的删除令牌 |
| `MOV_CLOUD_ENABLED`                            | 必须设为 `true` 才开放云端 ProRes；未设置按关闭处理          |
| `MOV_MAX_SECONDS_30` / `MOV_MAX_SECONDS_60`    | 可选，默认 `300` / `180` 秒                                  |
| `MOV_MAX_INPUT_BYTES` / `MOV_MAX_OUTPUT_BYTES` | 可选，默认 600 MiB / 8 GiB                                   |
| `MOV_MAX_CONCURRENT`                           | 可选，默认 `2`                                               |

> 不填任何环境变量也可以正常部署：静态站、普通录制、透明 WebM、透明 PNG 全部可用，只有 ProRes 选项会置灰并显示不可用原因。补环境变量后需在 Vercel **Redeploy** 才生效。
>
> Vercel 会检测 GitHub 更新自动部署；手动改用网页上传文件时，只需上传更新/新增的源码文件即可，无需上传 `node_modules`、`dist`、`public/soundfonts/MS-Basic.sf3`。

---

## 🔐 隐私与安全

- 普通预览、普通视频录制、透明 WebM、透明 PNG：**全部在当前浏览器本地处理**，所选素材不会上传到服务器。
- 仅当你主动选择 **ProRes 4444 透明 MOV（云端生成）** 时，录制文件才会临时上传到 Vercel Sandbox 转码环境，生成后由浏览器下载并自动清理，不进行长期保存。
- 示例库、背景图、设置保存在当前浏览器的本地存储中，不同设备/域名不互通；请自行保留原始曲谱、音频与导出成品。

---

## ⚠️ 已知限制

- 在线版不提供 **HEVC 透明 MOV** 与 **4K ProRes**，需使用本地 macOS / 本地版；
- 云端 ProRes 仅支持 **1080p**：30 fps 最长 5 分钟 / 60 fps 最长 3 分钟，输出 ≤ 8 GiB；Hobby 套餐 Sandbox 流量约 20 GB/月（1080p30 3 分钟约 3.9 GB，约 5 次），额度与可用性以 Vercel 为准；
- 透明 WebM 依赖浏览器对 MediaRecorder VP9 Alpha 的支持（推荐 Chrome / Edge），部分剪辑软件对 VP9 Alpha WebM 支持不一致；
- 在线字体（Google Fonts）在部分地区可能加载较慢，会自动回退到系统字体，不影响功能；
- 示例库绑定当前浏览器与域名，不提供导出；换设备或换域名后请用原始文件重新导入；
- 浏览器内录制为实时录制，录制一首完整曲目约需同样时长。

---

## 🙏 致谢与来源

**创意灵感与原始作品来自小红书创作者：一只晓風（小红书号：49866918671）**

- 原作/灵感来源链接：<https://www.xiaohongshu.com/explore/6b2135a4000000001100f292?xsec_token=ABTVnHQGeU-gEu_L3NCokmYO1m7C1Z3geQ-SRf_WjUKXw=&xsec_source=pc_user>
- 小红书号：**49866918671**
- 感谢原作者带来“让乐谱在画面里跳起来”的绝妙创意与视觉风格；本仓库是在原作品基础上的 Vercel 部署与工程化改造版，非原作者官方发布，原创意及相关内容的版权归原作者所有。如原作者对署名、链接或使用方式有任何要求，请通过仓库或原作者渠道联系调整。
- 同时感谢 Verovio、Three.js、spessasynth、Vite、React 与 Vercel 等开源项目和服务，让这个想法能够在浏览器中实现。

**使用范围**：仅供学习、教学与个人创作交流；第三方组件、音源与字体遵循各自许可（见 `public/soundfonts/LICENSE.md`、`public/notices/ui-moments.txt` 等）。

<div align="center">


**🎼 选一份曲谱，让音符在三维空间里跳舞吧。**

[![立即体验](https://img.shields.io/badge/%E2%96%B6%20%E7%AB%8B%E5%8D%B3%E4%BD%93%E9%AA%8C-score--motion--01.vercel.app-111111?style=for-the-badge)](https://score-motion-01.vercel.app/)

</div>

---

<a id="english-version"></a>

<div align="center">


# 🎼 Music Visualizer — English Version

### Turn every score into a living, glowing, dancing 3D performance.

[![Live Demo](https://img.shields.io/badge/%E2%96%B6%20Live%20Demo-score--motion--01.vercel.app-111111?style=for-the-badge)](https://score-motion-01.vercel.app/)
[![Vite](https://img.shields.io/badge/Vite-7-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![Three.js](https://img.shields.io/badge/Three.js-0.180-000000?logo=three.js&logoColor=white)](https://threejs.org/)
[![Vercel](https://img.shields.io/badge/Deploy-Vercel-000000?logo=vercel&logoColor=white)](https://vercel.com/)

</div>

### What is Music Visualizer?

**Music Visualizer** is a browser-based 3D workbench for music scores. Upload a **MusicXML / MXL** score (optionally add a MIDI or MP3 performance), and it will:

- **Read your score** — parse MusicXML / MXL and engrave every page precisely with Verovio;
- **Perform it automatically** — play with the built-in sampled soundfont even without an MP3, or sync to your own MIDI / MP3 performance;
- **Bring it to life in 3D** — notes, staff lines and glowing balls float, bounce, flow and sparkle in real time;
- **Record and export** — normal MP4 / WebM videos, transparent WebM / PNG, and an optional cloud-rendered ProRes 4444 transparent MOV.

It is made for **music education, score walkthroughs, short-video creation and stage visuals**.

> 💡 Original idea and source work by Xiaohongshu creator **一只晓風** (ID: **49866918671**). This repository is a Vercel deployment and engineering adaptation — see [Acknowledgements](#acknowledgements--credits).

---

### 🎬 Highlights

| Feature                             | What you get                                                 |
| ----------------------------------- | ------------------------------------------------------------ |
| 🎼 **Score-driven animation**        | Not random particles — real notes, beats, parts, beams and lyrics drive the motion |
| 🎹 **Sound without extra files**     | A built-in sampled soundfont (`MS-Basic.sf3`) plays the score automatically; MIDI and MP3 are also supported |
| 🌌 **Four stage presentations**      | Classic score stage, glowing "Light Score", green screen, and transparent background |
| 🎛 **Deep controls**                 | Serpentine / standard layout, per-voice colors, camera distance / elevation / roll, particles, bloom, jump style, bounciness, trails, ripples and more |
| 🎥 **Creator-ready export**          | 1080p / 4K at 30–120 fps ordinary video, transparent WebM (VP9 Alpha), transparent PNG, and optional cloud ProRes 4444 transparent MOV |
| 🖼 **Example library & backgrounds** | Save works and background images in your browser and switch between them anytime |
| 🚀 **Zero install**                  | No Node.js, FFmpeg or local launcher needed online — open in Chrome / Edge and create |
| 🔒 **Local by default**              | Preview, ordinary recording, transparent WebM and transparent PNG all run locally in your browser; no media is uploaded |

### 🚀 Try It Online Now

**👉 [https://score-motion-01.vercel.app/](https://score-motion-01.vercel.app/)**

Sample assets for your first run:

- [practice.musicxml](https://score-motion-01.vercel.app/examples/practice.musicxml) — required score (small 2-staff example)
- [practice.mid](https://score-motion-01.vercel.app/examples/practice.mid) — optional MIDI
- [practice.mxl](https://score-motion-01.vercel.app/examples/practice.mxl) — optional compressed score

> Use a recent desktop **Chrome / Edge**. The first animation loads a ~49 MB sampled soundfont, so an internet connection is needed once.

### 🧭 5-Step Quick Start

1. **Prepare a score** — one MusicXML / MXL file is enough; MIDI or MP3 of the same version are optional.
2. **Open the site** — go to [score-motion-01.vercel.app](https://score-motion-01.vercel.app/); nothing to install.
3. **Import** — choose your score in the **Import** panel (or drag and drop it onto the stage).
4. **Generate & play** — click **Generate Animation → Play**; the default settings are a good start.
5. **Record** — pick resolution & frame rate at the bottom, click **Start Recording**, then find the downloaded video in your browser downloads.

### Transparent video formats

| Format                           | Details                                                      | Best for                                        |
| -------------------------------- | ------------------------------------------------------------ | ----------------------------------------------- |
| **Transparent WebM (VP9 Alpha)** | Recorded and downloaded locally in the browser, no duration limit, no cloud round-trip (default) | Everyday transparent overlays and quick exports |
| **ProRes 4444 MOV (cloud)**      | Rendered by FFmpeg in a Vercel Sandbox, standard `.mov` container; 1080p only, 30 fps ≤ 5 min / 60 fps ≤ 3 min, output ≤ 8 GiB; requires cloud export enabled on the site and counts against quota | Editing pipelines that require `.mov`           |
| **HEVC MOV / 4K ProRes**         | Require macOS hardware encoding / local FFmpeg; available in the local desktop version only | Local macOS workflows                           |

> The checkerboard in transparent preview never appears in exported files. If cloud ProRes is disabled, out of quota or unavailable, the UI shows the exact reason and transparent WebM remains available.

### 🎛 Feature Details

- **Presentations**: Classic stage · Light Score (glowing balls, bloom and depth of field) · Green screen · Transparent background
- **Score & typography**: Serpentine / standard reading direction, paper colors (lavender / ivory / natural white / light gray)
- **Colors**: per-voice colors, staff & note colors, pitch-based coloring
- **Camera**: distance, elevation, roll, line-to-line transition and motion
- **Motion**: particle styles (stardust, ribbons, note dust, aurora, fireworks, ink wash…), jump style, glow, depth blur, idle orbit, landing ripples, trail forks
- **Audio sync**: preview speed, visual time offset (sync calibration), MIDI tracks and MP3 playback
- **Backgrounds**: upload JPG / PNG / WebP in Light Score mode, cover-fit with dimming control
- **Persistence**: settings, background image and example library live in the current browser

### 🛠 Tech Stack & Architecture

- **Frontend**: React 19 · TypeScript · Vite 7
- **3D**: Three.js
- **Engraving**: Verovio 6 (WASM; MusicXML layout runs locally in the browser)
- **Audio**: `@tonejs/midi`, `spessasynth_lib`, `.sf3` sampled soundfont
- **Optional cloud export**: Vercel Functions + `@vercel/sandbox` (FFmpeg inside a Linux microVM producing ProRes 4444 MOV)
- **Hosting**: static Vercel site + Serverless Functions

```text
Browser (Chrome / Edge)
 ├─ Import MusicXML / MIDI / MP3
 ├─ Verovio engraving → Three.js 3D stage → Web Audio playback
 ├─ Local export: MP4 / WebM, transparent WebM, transparent PNG
 └─ Optional cloud ProRes: /api/mov/config → create Sandbox → direct chunk upload → FFmpeg → download → auto stop
```

### Soundfont Chunks (GitHub Web-Upload Friendly)

`public/soundfonts/MS-Basic.sf3` is about 48.9 MiB, which exceeds GitHub's 25 MB per-file limit for web drag-and-drop uploads. The repository stores four chunks (`soundfont-parts/MS-Basic.sf3.part1`–`part4`, each under 17 MB) and `scripts/assemble-soundfont.mjs` reassembles and SHA-256-verifies the soundfont automatically during `npm run build`, `npm run dev` and Vercel builds. **Do not upload the generated `public/soundfonts/MS-Basic.sf3` manually.**

### 💻 Local Development & Deployment

Requires **Node.js ≥ 22.19.0** (Node 22.x latest is recommended for Vercel builds).

```bash
npm install          # install dependencies
npm run dev          # local dev (assembles the soundfont first)
npm run build        # assemble soundfont + type check + Vite build
npm test -- --run    # Vitest unit tests
npm run test:server  # node:test for the Sandbox job server
npm run preview      # preview the production build
```

### Vercel Environment Variables (needed only for cloud ProRes)

| Variable                                       | Purpose                                                      |
| ---------------------------------------------- | ------------------------------------------------------------ |
| `PUBLIC_SITE_ORIGIN`                           | Production site origin, e.g. `https://score-motion-01.vercel.app` (no trailing slash; comma-separate multiple origins) |
| `MOV_JOB_SECRET`                               | Random secret of at least 32 characters (48 recommended) for signing stop-job tokens |
| `MOV_CLOUD_ENABLED`                            | Must be `true` to enable cloud ProRes; unset is treated as off |
| `MOV_MAX_SECONDS_30` / `MOV_MAX_SECONDS_60`    | Optional, defaults `300` / `180` seconds                     |
| `MOV_MAX_INPUT_BYTES` / `MOV_MAX_OUTPUT_BYTES` | Optional, defaults 600 MiB / 8 GiB                           |
| `MOV_MAX_CONCURRENT`                           | Optional, defaults to `2`                                    |

> You can deploy with **no environment variables at all**: the static app, normal recording, transparent WebM and transparent PNG work immediately; only the ProRes option is greyed out with a visible reason. After adding variables, hit **Redeploy** in Vercel.
>
> Vercel redeploys automatically when GitHub changes. For manual GitHub web uploads, only changed/new source files are needed — never upload `node_modules`, `dist`, or `public/soundfonts/MS-Basic.sf3`.

### 🔐 Privacy & Security

- Preview, ordinary recording, transparent WebM and transparent PNG are processed **entirely in your browser**; no selected media is uploaded.
- Only when you explicitly choose **ProRes 4444 transparent MOV (cloud)** is the recording temporarily uploaded to the Vercel Sandbox transcoder, downloaded by the browser, and then automatically cleaned up — never stored long-term.
- Example library, background image and settings live in current browser storage and do not transfer across devices or domains; keep your original scores, audio files and exported videos.

### ⚠️ Known Limitations

- Online version does **not** offer **HEVC transparent MOV** or **4K ProRes** (use the local macOS / local build for those);
- Cloud ProRes is **1080p only**: ≤ 5 min at 30 fps / ≤ 3 min at 60 fps, output ≤ 8 GiB; Hobby Sandbox Data Transfer is about 20 GB/month (a 3-minute 1080p30 job is about 3.9 GB, roughly 5 jobs), subject to Vercel quotas and availability;
- Transparent WebM relies on browser MediaRecorder VP9 Alpha support (Chrome / Edge recommended); some NLEs have limited VP9 Alpha WebM support;
- Google Fonts may load slowly in some regions and falls back to system fonts without affecting functionality;
- Example library is bound to the current browser and domain and has no export; re-import original files after switching devices/domains;
- Browser recording is real-time: recording a full piece takes roughly the same duration.

### Acknowledgements & Credits

**Original idea and source work by Xiaohongshu creator 一只晓風 (Xiaohongshu ID: 49866918671).**

- Original post / inspiration: <https://www.xiaohongshu.com/explore/6b2135a4000000001100f292?xsec_token=ABTVnHQGeU-gEu_L3NCokmYO1m7C1Z3geQ-SRf_WjUKXw=&xsec_source=pc_user>
- Xiaohongshu ID: **49866918671**
- Huge thanks to the original creator for the inspiring idea and visual style of making scores dance on screen. This repository is a Vercel deployment / engineering adaptation, not an official release by the original author; all credit for the original creative work and related content belongs to the original author. If the original author has any request regarding attribution, links or usage, please contact via the repository or the author's channel and we will adjust promptly.
- Thanks as well to Verovio, Three.js, spessasynth, Vite, React and Vercel for making this possible in the browser.

**Usage**: for learning, teaching and personal creative exchange only; third-party components, soundfonts and fonts follow their respective licenses (see `public/soundfonts/LICENSE.md`, `public/notices/ui-moments.txt`, etc.).

<div align="center">


**🎼 Pick a score and let the notes dance in 3D.**

[![Try It Now](https://img.shields.io/badge/%E2%96%B6%20Try%20It%20Now-score--motion--01.vercel.app-111111?style=for-the-badge)](https://score-motion-01.vercel.app/)

</div>
