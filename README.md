# 戴拿奥特曼 3D 变身大决战（Ultraman Dyna 3D Motion Battle）

基于 **Three.js + MediaPipe PoseLandmarker** 的纯前端 3D 摄像头体感互动游戏，支持电脑、iPad 与手机浏览器打开即玩。

## 本地开发
```bash
npm install
npm run dev
```

## 部署到 Cloudflare Pages（通过 GitHub）
在 Cloudflare Dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git** 中选择本仓库，按如下配置即可：

- **Production branch**：`main`
- **Build command**：`npm run build`
- **Build output directory**：`dist`
- **环境变量（可选）**：`NODE_VERSION` = `20`

部署完成后，在项目的 **Custom domains** 中添加你的子域名（如 `ultraman.你的域名.com`），Cloudflare 会自动签发免费 HTTPS 证书，手机和 iPad 浏览器即可直接授权摄像头游玩。
