"use client";

/**
 * 场景入口（ThreadHeader.start 槽）—— 两个示例场景的快捷切换：
 * 「工单看板」（list_tickets）与「企业营收 BI」（list_revenue）。
 *
 * 切换只改变： starters 快捷指令组 + /api/chat 的 scenario 参数（进而选契约）；
 * 不新建线程、不影响右侧画布（画布/收藏按 DSL 中工具名自动路由）。
 */
import { setScenario, useScenario } from "@/lib/scenario";

const ENTRIES = [
  { id: "tickets", label: "工单看板", hint: "契约 list_tickets" },
  { id: "revenue", label: "企业营收 BI", hint: "契约 list_revenue" },
] as const;

export function ScenarioSwitcher() {
  const scenario = useScenario();

  return (
    <div className="demo-scenario-switch" role="tablist" aria-label="演示场景">
      {ENTRIES.map((entry) => {
        const active = scenario === entry.id;
        return (
          <button
            key={entry.id}
            type="button"
            role="tab"
            aria-selected={active}
            className={`demo-scenario-switch__btn${active ? " demo-scenario-switch__btn--active" : ""}`}
            title={`切换到${entry.label}（${entry.hint}）`}
            onClick={() => setScenario(entry.id)}
          >
            {entry.label}
          </button>
        );
      })}
    </div>
  );
}
