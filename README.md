<div align="center">

# ⚡ ULTRAMAN DYNA · 戴拿奥特曼 3D 变身大决战

**面向亲子与特摄迷的纯前端 3D 摄像头体感街机对战游戏**  
*挥手发月牙弯刀波 · 摆 L/十字射索尔捷特光线 · 通关 5 秒倒计时与高清戴拿同框合影*

<p>
  <a href="https://ultraman.cfeifei.com">
    <img src="https://img.shields.io/badge/🚀_在线试玩-ultraman.cfeifei.com-e62e3d?style=for-the-badge&labelColor=0b1326" alt="Live Demo" />
  </a>
</p>

<p>
  <img src="https://img.shields.io/badge/Three.js-0.172-000000?style=flat-square&logo=threedotjs&logoColor=white" alt="Three.js" />
  <img src="https://img.shields.io/badge/TensorFlow.js-MoveNet_Lightning_v4-FF6F00?style=flat-square&logo=tensorflow&logoColor=white" alt="TensorFlow.js" />
  <img src="https://img.shields.io/badge/Vite-6.x-646CFF?style=flat-square&logo=vite&logoColor=white" alt="Vite" />
  <img src="https://img.shields.io/badge/PWA-离线秒开-38e8ff?style=flat-square&logo=pwa&logoColor=061326" alt="PWA Offline" />
  <img src="https://img.shields.io/badge/EdgeOne_Makers-极速托管-0052D9?style=flat-square&logo=tencentqq&logoColor=white" alt="EdgeOne Makers" />
  <img src="https://img.shields.io/badge/Privacy-100%25_本地识别不上传-22c55e?style=flat-square" alt="Privacy Local AI" />
  <a href="./LICENSE">
    <img src="https://img.shields.io/badge/License-MIT_(Code_Only)-3b82f6?style=flat-square" alt="MIT License (Code Only)" />
  </a>
</p>

<br />

### 🌐 立即开玩：**[https://ultraman.cfeifei.com](https://ultraman.cfeifei.com)**
<sub>支持电脑、iPad（横竖屏自适应）与手机浏览器打开即玩 · 首次加载后支持添加到主屏幕离线秒开</sub>

</div>

---

## 🎬 运行截图（Gameplay Showcase）

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/screenshots/01-start-screen.png" alt="启动界面与离线预热" width="100%" />
      <br />
      <sub><b>✨ 启动大厅</b> · 动作指引、后台 AI 预热、离线缓存状态与一键检查更新</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/screenshots/02-crescent-slash.png" alt="手刀月牙弯刀光波" width="100%" />
      <br />
      <sub><b>🌙 月牙弯刀光波</b> · 左右手刀挥出 3D 弧形月牙能量刃与三连击金色十字斩</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="docs/screenshots/03-solgent-beam.png" alt="索尔捷特必杀光线" width="100%" />
      <br />
      <sub><b>⚡ 索尔捷特光线</b> · 有能量随时摆 L / 十字发射激光，满 5 星触发终极对波</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/screenshots/04-photo-studio.png" alt="光之小勇士合影拍照馆" width="100%" />
      <br />
      <sub><b>📸 光之小勇士合影馆</b> · 3 款特摄高清戴拿立绘 · 默认 5 秒倒计时自动拍照</sub>
    </td>
  </tr>
</table>

---

## 🌟 核心特性

- **🎥 100% 浏览器本地 AI 体感追踪（隐私零上传）**
  - 采用轻量级 **TensorFlow.js + MoveNet SinglePose Lightning v4**（仅 `4.44 MB`），WebGL GPU 实时推理；
  - 专为小朋友优化的 **Smart ROI 动态 2× 裁切变焦** 与 200ms 滑动窗口挥拳检测，站远 1.5~2 米依然灵敏且静止不误触；
  - 针对 **iPadOS Safari / PWA 横屏倒立 Bug** 提供三重防护：非隐藏渲染树挂载 + AI 自动探测倒立并扶正 + 一键 `🔄 旋转` 兜底按钮。
- **⚔️ 街机级 3D 变身与沉浸式波次演出**
  - 完整特摄流程：**单手高举闪光变身 → 熔岩巨兽档案登场 → 弯刀光波连打 → 挥手击碎滚石 → 双手高举跳过红光地震波 → 满星索尔捷特终极对波**；
  - 能量机制更爽快：开局自带 60% 能量且持续回能，战斗中随时摆出 **L / 十字手势** 即可持续发射索尔捷特光线，满 5 颗星进入压制对波决胜；
  - 全程配有中文鼓励语音引导与 Web Audio API 实时合成特摄音效（激光、变身闪光、爆炸、怪兽咆哮、快门倒计时）。
- **📸 胜利勋章 + 高清戴拿合影拍照馆**
  - 通关后可与 **3 款精修特摄戴拿奥特曼高清立绘**（经典十字光线 / 闪光高举右拳 / 戴拿点赞合影）同框合影；
  - **默认 5 秒自动倒计时拍照**（`5 → 4 → 3 → 2 → 1 → 咔嚓`），无需跑到屏幕前按快门；
  - 拍完后支持 **一键重新拍照**，重拍时可自由选择 **「📷 手动拍照」** 或 **「⏱ 5秒倒计时拍」**，自动按 `ultraman-YYYYMMDD-001.png` 命名下载。
- **⚡ 国内极速加载 + 离线 PWA + 自动热更新**
  - 大体积模型与配音支持多源 CDN 镜像自动测速与断流切换（`cdn.jsdmirror.com` → `fastly.jsdelivr.net` → 源站兜底）；
  - 双层 Service Worker 缓存分离：网页外壳走 **1.8 秒网络优先 + 构建版本号自动更新**，升级发版时自动复用未变更的 `three.js` / `tfjs.js` 分包，并 **永久保留 4.44 MB AI 模型缓存**。
- **📦 自定义 `.glb` 3D 模型替换**
  - 内置 55 骨骼戴拿闪亮型 3D 模型（支持实时映射上半身姿态），也支持在首页直接拖拽或导入自定义 `.glb / .gltf` 模型体验。

---

## 🎮 操作指南（体感 & 键鼠双模式）

| 玩法阶段 | 📷 摄像头体感动作（推荐） | ⌨️ 键鼠体验模式 | 效果说明 |
| :--- | :--- | :--- | :--- |
| **✨ 开场闪光变身** | 高举任意一只手保持 0.65 秒 | 点击「直接变身」或按 `Space` | 触发金色闪光变身，戴拿空降登场 |
| **🌙 手刀弯刀光波** | 双手交替向前大力挥手 / 劈砍 | 按 `J` 或鼠标左键 | 发射 3D 弧形月牙弯刀光波，连击攒星能并击碎飞石 |
| **🦘 躲避红光地震波** | 双手同时高举过头（或原地轻跳） | 按 `Space` | 跃起躲避怪兽震荡波，完美躲避直接奖励 +1 颗星 |
| **⚡ 索尔捷特必杀光线** | 双臂在胸前摆 **L 形 / 十字手势不动** | 按住 `K` / `F` 或鼠标右键 | 能量 ≥ 12% 随时发射长激光；满 5 星触发终极对波终结怪兽 |
| **🎯 校准 / 纠偏** | 点右下角 `🎯 校准` / `🔄 旋转` | 按 `C` 校准 / `R` 重开一局 | 修正站位高度，或一键旋转纠正横屏倒立画面 |
| **🙌 免手触再来一局** | 结算界面双手高举过头 | 按 `R` 或点击「再次变身迎战」 | 全程无需触碰屏幕，小朋友自己就能连续畅玩 |

---

## 🏗️ 技术架构

```mermaid
flowchart LR
    Cam["📷 摄像头 / iPad 方向扶正"] --> AI["🧠 MoveNet Lightning v4<br/>Smart ROI 2× 变焦 (WebGL)"]
    AI --> Gesture["⚡ 动作状态机<br/>挥手弯刀波 / 跳跃 / L十字光线"]
    Gesture --> Engine["🎮 Three.js 3D 战斗引擎<br/>55骨骼戴拿 · 熔岩巨兽 · 月牙/光线 VFX"]
    Engine --> Audio["🔊 Web Audio 特摄音效<br/>+ 中文语音引导"]
    Engine --> Photo["📸 合影拍照馆<br/>5秒倒计时 · 3款高清戴拿立绘"]
    CDN["🌐 EdgeOne Makers + CDN 镜像"] --> SW["⚡ 双层缓存 Service Worker<br/>外壳自动更新 · 模型持久化离线"]
    SW --> Engine
```

### 目录结构

```text
ultraman-game/
├── index.html                  # 主界面、HUD、变身仪式与合影拍照馆 DOM
├── edgeone.json                # 腾讯云 EdgeOne Makers 缓存与相机权限响应头
├── vite.config.js              # Vite 分包（three/tfjs）与构建版本号自动注入插件
├── docs/screenshots/           # README 运行截图
├── public/
│   ├── sw.js                   # 双层缓存 Service Worker（1.8s 网络优先 + 模型持久化）
│   ├── robots.txt              # 禁止搜索引擎收录（个人学习/亲子自用站点）
│   ├── _headers                # Cloudflare Pages 兼容响应头配置
│   ├── manifest.webmanifest    # PWA 主屏幕清单
│   ├── models/
│   │   ├── ultraman-dyna.glb   # 55 骨骼戴拿奥特曼 3D 模型（468 KB）
│   │   └── movenet-v4/         # 官方 MoveNet SinglePose Lightning v4 权重（4.44 MB）
│   ├── images/dyna-poses/      # 3 款特摄高清戴拿合影透明立绘（WebP）
│   └── audio/voice/            # 12 条中文语音引导音频
└── src/
    ├── main.js                 # 启动入口、SW 注册与前台自动检查更新
    ├── game.js                 # 核心波次导演、HUD 同步、合影拍照馆与倒计时控制
    ├── poseTracker.js          # MoveNet 推理、Smart ROI、儿童动作判定与自动旋转扶正
    ├── ultraman.js             # 戴拿控制、光线/屏障状态与延迟程序化兜底模型
    ├── glbAvatar.js            # 55 骨骼实时动作重定向
    ├── kaiju.js                # 熔岩巨兽 AI、巨石投掷、再生与震荡波
    ├── vfx.js                  # 月牙弯刀光波、索尔捷特对波、火球与粒子特效
    ├── arena.js                # 阳光都市公园 3D 竞技场
    ├── audio.js                # Web Audio 程序化特摄音效与快门倒计时音
    ├── voice.js                # 适配 iOS Safari 的 Web Audio 语音队列
    └── assetUrls.js            # 多源国内 CDN 镜像测速与慢速自动故障切换
```

---

## 🛠️ 本地开发与部署

### 1. 本地运行
需要 **Node.js 18+**（推荐 Node 20+）：

```bash
git clone https://github.com/LiuKay/ultraman-game.git
cd ultraman-game
npm install
npm run dev
```

打开终端提示的 `http://localhost:5173` 即可在本地体验（`localhost` 下浏览器允许直接调用摄像头）。

### 2. 生产构建
```bash
npm run build
npm run preview
```
构建时 [vite.config.js](vite.config.js) 会自动拆分 `three` / `tfjs` 分包，并向前端与 `dist/sw.js` 注入唯一构建版本号，确保线上客户端自动刷新到最新版。

### 3. 一键部署上线（免费 + 自动 HTTPS）

> ⚠️ **注意**：iPad / 手机浏览器出于安全限制，**仅在 `https://` 加密网址下允许调用摄像头**。

- **推荐：腾讯云 EdgeOne Makers（国内访问快、免备案可用全球不含大陆节点）**
  - 导入 GitHub 仓库 → 框架选择 `Vite` → 构建命令 `npm run build` → 输出目录 `dist`；
  - 项目根目录已内置 [edgeone.json](edgeone.json)，自动配置 `/sw.js` 与 `index.html` 不缓存、静态资源 1 年强缓存及 `Permissions-Policy: camera=(self)`；
  - 绑定自定义域名并开启免费边缘 HTTPS 证书 + 强制 HTTPS 即可。
- **备选：Cloudflare Pages / Vercel / Netlify**
  - 同样导入 GitHub 仓库，构建命令 `npm run build`，输出目录 `dist`，项目已同时内置 [public/_headers](public/_headers)。

---

## 📄 开源协议与免责声明（License & Disclaimer）

### 开源协议（仅限原创源代码）
本仓库内的**原创源代码**（`src/`、`index.html`、`vite.config.js`、`public/sw.js` 等）采用 **[MIT License](LICENSE)** 开源。

> ⚠️ **授权范围除外说明**：[LICENSE](LICENSE) 中的 MIT 授权**仅适用于本项目的原创源代码，不包含** `public/models/`、`public/images/`、`public/audio/` 目录下的第三方 3D 模型、AI 模型权重、同人合影立绘与中文配音素材。上述素材均受其原权利方或原协议约束，不随代码一并授予商用或二次分发许可。

### 版权与免责声明

本项目为**个人前端技术学习、体感交互实验与家庭亲子娱乐用途的非官方同人作品（Unofficial Fan Project）**，完全免费且不含任何广告、收费、打赏或商业推广行为：

1. **IP 与商标归属**：`奥特曼（ULTRAMAN）`、`戴拿奥特曼（ULTRAMAN DYNA）`、`哥莫拉（GOMORA）`、`索尔捷特光线` 等相关角色形象、名称与特摄设定，其著作权与商标权均归 **圆谷制作株式会社（Tsuburaya Productions Co., Ltd.）** 及其各地区官方授权代理方所有。本项目与圆谷制作及任何官方机构无任何关联，亦非官方出品。
2. **第三方素材与原创范围**：
   - 项目中的游戏交互逻辑、体感识别算法、程序化 3D 场景与怪兽、特效、音效及动态 BGM（`src/bgm.js`、`src/audio.js`）均为独立原创代码；
   - 默认角色 3D 模型（`public/models/ultraman-dyna.glb`）来自互联网公开免费下载的第三方建模素材，合影参考立绘为个人学习测试用同人生成图，仅供非商业个人欣赏与技术演示，**请勿将本仓库内的角色模型、立绘或配音素材用于任何商业用途或二次商用分发**；
   - 开源依赖遵循各自许可协议：Three.js（MIT）、TensorFlow.js / MoveNet（Apache-2.0）、Vite（MIT）。
3. **侵权反馈与即刻下架**：如权利方或素材原作者认为本仓库或演示站点中的任何内容侵犯了您的合法权益，请通过 GitHub Issues 或联系仓库维护者告知，我们将在确认后第一时间移除相关内容或关闭公开展示。

---

<div align="center">
  <sub>Made with ⚡ Light of Dyna · 愿每个小朋友都能变身光之小勇士</sub>
</div>
