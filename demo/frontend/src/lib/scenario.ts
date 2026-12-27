/**
 * 演示场景切换（客户端）—— 工单看板 ⇄ 企业营收 BI ⇄ 任意契约自动发现场景。
 *
 * - 模块级轻量 store（subscribe/useSyncExternalStore）：ThreadHeader 的场景入口
 *   与 starters 列表即时联动，切场景不改线程/画布结构；
 * - 场景 id = 契约文件名（契约自动发现后不再限于两个内置场景）；
 * - 发送消息时由 fetchLLM 的自定义 fetch 装饰器读取当前场景注入请求体
 *   （scenario 字段），/api/chat 据此按发现列表校验并选契约 —— 传输层仍是
 *   官方 fetchLLM + agUIAdapter；
 * - 选择持久化到 localStorage，刷新页面保持上次场景。
 */
import { useSyncExternalStore } from "react";
import type { ScenarioId } from "./contract";

const STORAGE_KEY = "openui-rest-binding-demo:scenario";

let current: ScenarioId = "tickets";
let initialized = false;
const listeners = new Set<() => void>();

function readStored(): ScenarioId {
  if (typeof window === "undefined") return "tickets";
  try {
    // 任意已发现场景 id（契约文件名）；不在发现列表的值由消费方回落处理
    return window.localStorage.getItem(STORAGE_KEY) ?? "tickets";
  } catch {
    return "tickets";
  }
}

function init() {
  if (initialized) return;
  initialized = true;
  current = readStored();
}

/** 当前场景（发送请求的即时读取点；不触发 React 订阅）。 */
export function getScenario(): ScenarioId {
  init();
  return current;
}

/** 切换场景（持久化 + 通知订阅者）。 */
export function setScenario(next: ScenarioId): void {
  init();
  if (next === current) return;
  current = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, next);
  } catch {
    /* 持久化失败不影响切换 */
  }
  for (const fn of listeners) fn();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** React 组件订阅场景变化（SSR 快照固定为工单场景，客户端水合后校正）。 */
export function useScenario(): ScenarioId {
  return useSyncExternalStore(
    subscribe,
    () => getScenario(),
    () => "tickets",
  );
}
