/**
 * LUI 调试开关（客户端）——「Prompt」「DSL」两个布尔，对话内实时穿插调试内容。
 *
 * 模式对齐 lib/scenario.ts 的模块级 holder（get/set + 订阅）：
 * - React 外可读：fetchLLM 的自定义 fetch 装饰器在**发送请求的瞬间**读取
 *   getDebugFlags()，把 `debug: { prompt, dsl }` 注入 /api/chat 请求体
 *   （与 scenario 同一装饰点，见 HomeClient.tsx）；
 * - React 内订阅：useDebugFlags()（useSyncExternalStore）驱动 chip 的
 *   按下态；chip 点击 → setDebugFlag 写回模块 holder。
 *
 * 语义：toggle 打开 = **从下一次发送起**，/api/chat 在对话内按时间顺序实时
 * 穿插该类调试消息（prompt：请求发出的瞬间展示本轮真实发送的 messages；
 * dsl：生成完成展示终稿 DSL），不再是事后的浮动面板预演（见 route.ts 的
 * prompt-debug / dsl-debug 两类消息）。
 *
 * 不持久化（区别于 scenario 的 localStorage）：调试是会话内行为，刷新页面
 * 即复位全关，避免遗留的调试消息污染后续会话观感。
 */
import { useSyncExternalStore } from "react";

export interface DebugFlags {
  /** 打开后：每轮请求发出的瞬间，对话内实时展示该轮真实发送的提示词（prompt-debug 消息）。 */
  prompt: boolean;
  /** 打开后：生成完成时，对话内实时展示终稿 DSL（dsl-debug 消息）。 */
  dsl: boolean;
}

let current: DebugFlags = { prompt: false, dsl: false };
const listeners = new Set<() => void>();

/** 当前调试开关（发送请求的即时读取点；不触发 React 订阅）。 */
export function getDebugFlags(): DebugFlags {
  return current;
}

/** 切换单个开关（通知订阅者；值未变化时为无操作）。 */
export function setDebugFlag(key: keyof DebugFlags, value: boolean): void {
  if (current[key] === value) return;
  current = { ...current, [key]: value };
  for (const fn of listeners) fn();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** React 组件订阅调试开关（SSR 快照与初始客户端状态一致：默认全关）。 */
export function useDebugFlags(): DebugFlags {
  return useSyncExternalStore(subscribe, getDebugFlags, getDebugFlags);
}
