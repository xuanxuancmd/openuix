"use client";

/**
 * 场景入口（ThreadHeader.start 槽）—— 契约自动发现的场景切换器。
 *
 * 初始按钮组来自 SSR 注入（app/page.tsx 扫描 contracts/ 的结果，保证服务端
 * 渲染即含全部场景）；挂载后再 fetch /api/scenarios 刷新一次（覆盖同会话内
 * 极端时序：契约文件在页面加载后才落盘）。切换只改变：starters 快捷指令组 +
 * /api/chat 的 scenario 参数（进而按发现列表选契约）；不新建线程、不影响右侧
 * 画布（画布/收藏按 DSL 中工具名自动路由）。
 */
import { useEffect, useState } from "react";
import { scenarioLabel, type ScenarioInfo } from "@/lib/contract";
import { setScenario, useScenario } from "@/lib/scenario";

export interface ScenarioSwitcherProps {
  /** SSR 注入的初始场景列表（契约自动发现的扫描结果）。 */
  initial: ScenarioInfo[];
}

export function ScenarioSwitcher({ initial }: ScenarioSwitcherProps) {
  const scenario = useScenario();
  const [entries, setEntries] = useState<ScenarioInfo[]>(initial);

  // 挂载时 fetch /api/scenarios 渲染按钮组（每请求实时扫描；失败保留 SSR 列表）
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/scenarios", { cache: "no-store", signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { scenarios?: ScenarioInfo[] } | null) => {
        if (Array.isArray(data?.scenarios)) setEntries(data.scenarios);
      })
      .catch(() => {
        /* 发现接口失败时保留 SSR 注入列表 */
      });
    return () => controller.abort();
  }, []);

  return (
    <div className="demo-scenario-switch" role="tablist" aria-label="演示场景">
      {entries.map((entry) => {
        const active = scenario === entry.id;
        return (
          <button
            key={entry.id}
            type="button"
            role="tab"
            aria-selected={active}
            className={`demo-scenario-switch__btn${active ? " demo-scenario-switch__btn--active" : ""}`}
            title={`切换到${scenarioLabel(entry)}（契约 ${entry.tool}）`}
            onClick={() => setScenario(entry.id)}
          >
            {scenarioLabel(entry)}
          </button>
        );
      })}
    </div>
  );
}
