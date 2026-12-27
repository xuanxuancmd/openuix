/**
 * starters 快捷指令生成（client 纯函数，模拟数据自动识别体系）。
 *
 * - 内置两场景（工单/营收）保留既有精选文案（一字不差）；
 * - 通用场景（契约自动发现，如 inventory）按场景信息自动生成
 *   「生成{title}看板」式提问模板 —— 点击即以该场景发 /api/chat；
 * - 当前场景不在发现列表（如契约文件被删）时回落首个内置场景。
 */
import type { ConversationStarterProps } from "@openuidev/react-ui";
import { scenarioLabel, type ScenarioId, type ScenarioInfo } from "./contract";

/** 内置场景的精选 starter（与既有文案一字不差）。 */
const CURATED_STARTERS: Partial<Record<ScenarioId, ConversationStarterProps[]>> = {
  tickets: [
    {
      displayText: "工单看板",
      prompt: "做一个工单看板：按时间范围和状态筛选，展示工单总数、未处理数量、金额明细",
    },
    { displayText: "金额趋势图表", prompt: "画一个最近工单的金额趋势图表，附带汇总" },
    { displayText: "工单表格", prompt: "给一个工单表格，包含主题、创建时间、金额、状态列" },
  ],
  revenue: [
    {
      displayText: "企业营收 BI",
      prompt: "做一个企业营收 BI 大屏：按时间范围和业务线筛选，展示总营收、订单量、客单价、月度趋势、业务线对比和地区占比",
    },
    { displayText: "营收趋势图表", prompt: "画一个企业营收的月度趋势图表，附带业务线对比和地区占比" },
    { displayText: "营收明细表格", prompt: "给一个营收明细表格，包含月份、业务线、地区、营收、订单量列" },
  ],
};

/** 通用场景：由场景信息生成「生成{title}看板」式提问模板（标题已含"看板"则不重复拼接）。 */
function genericStarters(info: ScenarioInfo): ConversationStarterProps[] {
  const base = info.title.endsWith("看板") ? info.title : `${info.title}看板`;
  return [
    {
      displayText: scenarioLabel(info),
      prompt: `生成${base}：展示${info.fields.join("、")}，支持筛选与手动刷新`,
    },
    { displayText: `${info.title}明细表格`, prompt: `给我一份${base}的明细表格` },
  ];
}

/** 当前场景的 starters：内置场景用精选文案，通用场景自动生成；无可用场景返回空。 */
export function starterList(scenarios: ScenarioInfo[], current: ScenarioId): ConversationStarterProps[] {
  const info =
    scenarios.find((s) => s.id === current) ??
    scenarios.find((s) => s.id === "tickets") ??
    scenarios[0];
  if (!info) return [];
  return CURATED_STARTERS[info.id] ?? genericStarters(info);
}
