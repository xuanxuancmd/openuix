"use client";

/**
 * 首页 —— 左约 1/3 对话区 + 右侧画布区（布局硬性要求）。
 *
 * - 对话区：复用 @openuidev/react-ui 的 AgentInterface（左聊天 + 右 workspace 布局）
 *   与其 GenUI 消息渲染（componentLibrary=openuiLibrary；默认无 toolProvider →
 *   对话内草稿即 §10.2 方案 A 的 defaults 静态渲染）；
 * - 双场景入口：ThreadHeader.start 槽放 ScenarioSwitcher（工单看板 ⇄ 企业营收 BI），
 *   starters 快捷指令随场景切换；/api/chat 请求体由 fetchLLM 的自定义 fetch
 *   装饰器注入当前 scenario 参数（官方 fetchLLM + agUIAdapter 传输零改动复用）；
 * - 画布区：AgentInterface.Workspace 槽自绘（Mode C），承载 DraftCanvas ——
 *   草稿静态预览（§10.2 方案 B fixture provider，双工具注册按 DSL 工具名路由）
 *   + 收藏固化入口 + 收藏列表；
 * - LLM 传输：fetchLLM → /api/chat（AG-UI SSE 流），线程存 localStorage。
 */
import { DraftCanvas } from "@/components/DraftCanvas";
import { PipelineTimeline } from "@/components/PipelineTimeline";
import { ScenarioSwitcher } from "@/components/ScenarioSwitcher";
import { localStorageChat } from "@/lib/local-storage";
import { getScenario, useScenario } from "@/lib/scenario";
import { agUIAdapter, AgentInterface, fetchLLM, openuiLibrary, useSystemThemeMode } from "@openuidev/react-ui";
import type { ConversationStarterProps } from "@openuidev/react-ui";

/** 两组 starter 快捷指令：按场景切换（「工单看板」/「企业营收 BI」两个场景入口）。 */
const STARTERS: Record<string, ConversationStarterProps[]> = {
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

const { llm, storage } = localStorageChat(
  fetchLLM({
    url: "/api/chat",
    // 官方 SSE 适配器：/api/chat 输出 AG-UI 事件流（MOCK 与真实模式同形）
    streamAdapter: agUIAdapter(),
    // 官方 fetchLLM 的传输注入点：仅装饰请求体（追加当前场景参数），
    // 发送/流式解析全部复用官方实现 —— 零平行传输管线。
    fetch: (input, init) => {
      let nextInit = init;
      if (init?.body && typeof init.body === "string") {
        try {
          const body = JSON.parse(init.body) as Record<string, unknown>;
          nextInit = { ...init, body: JSON.stringify({ ...body, scenario: getScenario() }) };
        } catch {
          /* 保持原请求体 */
        }
      }
      return globalThis.fetch(input, nextInit);
    },
  }),
  "openui-rest-binding-demo",
);

export default function Page() {
  const mode = useSystemThemeMode();
  const scenario = useScenario();

  return (
    <div className="demo-shell">
      <AgentInterface
        llm={llm}
        storage={storage}
        componentLibrary={openuiLibrary}
        agentName="OpenUI 契约演示"
        theme={{ mode }}
        components={{ ToolCallTimeline: PipelineTimeline }}
        starterVariant="short"
        starters={STARTERS[scenario]}
      >
        {/* 对话区头部：两场景入口（切换 starters 组 + /api/chat 的 scenario 参数） */}
        <AgentInterface.ThreadHeader start={<ScenarioSwitcher />} />
        {/* 右侧画布：Workspace 槽（Mode C）替换默认 artifact 轨道 */}
        <AgentInterface.Workspace>
          <DraftCanvas />
        </AgentInterface.Workspace>
      </AgentInterface>
    </div>
  );
}
