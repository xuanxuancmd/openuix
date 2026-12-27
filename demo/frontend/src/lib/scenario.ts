/**
 * 演示场景切换（客户端，工单看板 ⇄ 企业营收 BI）。
 *
 * - 模块级轻量 store（subscribe/useSyncExternalStore）：ThreadHeader 的场景入口
 *   与 starters 列表即时联动，切场景不改线程/画布结构；
 * - 发送消息时由 fetchLLM 的自定义 fetch 装饰器读取当前场景注入请求体
 *   （scenario 字段），/api/chat 据此选契约 —— 传输层仍是官方 fetchLLM + agUIAdapter；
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
    return window.localStorage.getItem(STORAGE_KEY) === "revenue" ? "revenue" : "tickets";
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
    () => "tickets" as ScenarioId,
  );
}
