"use client";

/**
 * 首页客户端主体（SSR 由 app/page.tsx server 组件注入发现的场景列表）。
 *
 * - 对话区：复用 @openuidev/react-ui 的 AgentInterface（左聊天 + 右 workspace 布局）
 *   与其 GenUI 消息渲染（componentLibrary=openuiLibrary；默认无 toolProvider →
 *   对话内草稿即 §10.2 方案 A 的 defaults 静态渲染）；
 * - 场景入口：ThreadHeader.start 槽放 ScenarioSwitcher（契约自动发现：内置工单/
 *   营收 + 人工补充场景），starters 快捷指令按场景动态生成（内置两场景保留
 *   既有文案）；/api/chat 请求体由 fetchLLM 的自定义 fetch 装饰器注入当前
 *   scenario 参数（官方 fetchLLM + agUIAdapter 传输零改动复用）；
 * - 画布区：AgentInterface.Workspace 槽自绘（Mode C），承载 DraftCanvas ——
 *   草稿静态预览（§10.2 方案 B fixture provider，按 DSL 工具名路由）
 *   + 收藏固化入口 + 收藏列表；
 * - LLM 传输：fetchLLM → /api/chat（AG-UI SSE 流），线程存 localStorage。
 */
import { useMemo } from "react";
import { DraftCanvas } from "@/components/DraftCanvas";
import { PipelineTimeline } from "@/components/PipelineTimeline";
import { ScenarioSwitcher } from "@/components/ScenarioSwitcher";
import { localStorageChat } from "@/lib/local-storage";
import { getScenario, useScenario } from "@/lib/scenario";
import { starterList } from "@/lib/starters";
import type { ScenarioInfo } from "@/lib/contract";
import { agUIAdapter, AgentInterface, fetchLLM, openuiLibrary, useSystemThemeMode } from "@openuidev/react-ui";

export interface HomeClientProps {
  /** SSR 期扫描 contracts/ 目录发现的场景（契约自动发现；刷新页面即重新扫描）。 */
  initialScenarios: ScenarioInfo[];
}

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

export function HomeClient({ initialScenarios }: HomeClientProps) {
  const mode = useSystemThemeMode();
  const scenario = useScenario();
  // starters 按场景动态生成：内置两场景精选文案，通用场景「生成{title}看板」式模板
  const starters = useMemo(() => starterList(initialScenarios, scenario), [initialScenarios, scenario]);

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
        starters={starters}
      >
        {/* 对话区头部：场景入口（契约自动发现；切换 starters 组 + /api/chat 的 scenario 参数）。
            showChatTitle=false：ThreadHeader 是 1fr/auto/1fr 三列网格，左列（本 demo 的
            场景 tab 行，约 234px）与中央标题列（自动命名的长标题，上限 360px）在 420px
            的对话列内必然争抢轨道 —— 中央列把左列压到 6px，tab 溢出到标题下方被其盖住
            （问题 C）。关闭标题后中央列为空，tab 不再被任何内容绘制覆盖。 */}
        <AgentInterface.ThreadHeader
          start={<ScenarioSwitcher initial={initialScenarios} />}
          showChatTitle={false}
        />
        {/* 右侧画布：Workspace 槽（Mode C）替换默认 artifact 轨道 */}
        <AgentInterface.Workspace>
          <DraftCanvas scenarios={initialScenarios} />
        </AgentInterface.Workspace>
      </AgentInterface>
    </div>
  );
}
