import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "OpenUI 契约 Demo · 草稿 → 固化 → 动态 REST 刷新",
  description:
    "左侧 1/3 对话生成 OpenUI DSL（工单看板 / 企业营收 BI 双场景），右侧画布静态预览；收藏固化后进入独立大屏，周期轮询 demo/backend 的时变工单与营收数据。",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
