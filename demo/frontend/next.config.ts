import type { NextConfig } from "next";
import path from "node:path";

// demo/frontend 通过 link:../../packages/lang-core 依赖仓库源码包，其 dist/
// 位于本应用目录之外；把 Turbopack 根放宽到仓库根，链接依赖才能进入构建。
//
// NEXT_DIST_DIR（可选）：Next 16 的 dev 锁与编译缓存都在 distDir（默认 .next）
// 之下且按项目目录互斥 —— 同目录并行第二个 dev server（如 e2e 用独立端口
// 验证时，3000 已有常驻服务）需换 distDir 才能启动。未设置时保持默认 .next。
const distDir = process.env.NEXT_DIST_DIR;

const nextConfig: NextConfig = {
  ...(distDir ? { distDir } : {}),
  turbopack: {
    root: path.resolve(process.cwd(), "../.."),
  },
  experimental: {
    turbopackMinify: false,
  },
};

export default nextConfig;
