"use client";

/**
 * LUI 调试开关（主页面 ThreadHeader.end 槽）——「DSL」/「Prompt」两个调试 toggle。
 *
 * ## 语义（本轮改造：浮动面板预演 → 对话内实时穿插）
 *
 * chip 是"**本轮起对话内显示该类调试内容**"的开关，不再有面板：
 * - Prompt 开：每次发送请求的瞬间，/api/chat 在对话内发出 `prompt-debug(-N)`
 *   消息 —— 内容为该轮**真实**将发送的 messages（system/历史/本轮 user，
 *   反思轮含追加的错误反馈），按 `=== system ===` 等分节展示；
 * - DSL 开：生成闭环产出终稿后、摘要行之前，对话内发出 `dsl-debug` 消息
 *   —— markdown 代码围栏包裹的 fullDsl 终稿。
 * 两类消息按到达顺序在 Thread 时间线自然穿插（对比旧的浮动面板"事后预演"，
 * 这里的内容就是本轮真实发生的东西，无需另发 /api/debug/prompt 请求）。
 * 状态存 lib/debug-flags.ts（模块级 holder）；fetchLLM 的 fetch 装饰器在
 * 发送瞬间读取注入 /api/chat 请求体（`debug: { prompt, dsl }`）。
 *
 * ## 为什么不占 ThreadHeader 行内宽度（问题 C 教训：别引入新覆盖）
 *
 * ThreadHeader 是 `1fr/auto/1fr` 三列网格 + `position:absolute` 浮层（thread.scss：
 * 滚动区只保留固定 48px 避让高度），start 槽的场景 tab 行在 420px 最小列宽下
 * 已经溢出自己的 1fr 轨道——任何加进网格行内的内容（end/center 槽）都会与
 * tab 相向争抢同一行。因此本组件在 header 行内**零 in-flow 占位**：
 *
 *   <div class="demo-debug-host">          ← 0×0 占位（end 槽内，不参与网格行宽）
 *     <div class="demo-debug-layer">       ← absolute，锚在 ThreadHeader 下沿
 *       <div class="demo-debug-toolbar">   ← 「DSL」「Prompt」两个小开关（右对齐）
 *
 * 调试层用 ResizeObserver 把滚动区避让量（--openui-agent-floating-top，内联写到
 * chat panel 上）同步为「header + 调试层」实际高度 —— 这是官方 Composer
 * useComposerSlotHeight 的同款模式（ResizeObserver → CSS 变量），聊天内容永远
 * **往下让位**而不是被盖住。面板移除后层高恒为一条 toolbar，避让量随之回落，
 * observer 保留以兜底（字体缩放等仍会引起 header 高度变化）。
 */
import { useEffect, useRef } from "react";
import { setDebugFlag, useDebugFlags } from "@/lib/debug-flags";

/**
 * LUI 调试入口（ThreadHeader.end 槽）。header 行内零占位，调试层 absolute 锚在
 * ThreadHeader 下沿：toolbar（两个 toggle）常驻；开关状态写入模块级 holder
 * （lib/debug-flags.ts），由 fetch 装饰器在发送请求的瞬间读取。
 */
export function DebugInspector() {
  const flags = useDebugFlags();

  const layerRef = useRef<HTMLDivElement | null>(null);

  // 镜像官方 Composer 的 ResizeObserver → CSS 变量模式（useComposerSlotHeight）：
  // 滚动区默认只给浮动 ThreadHeader 保留了固定 48px；本调试层贴在其下沿，把
  // 避让量同步为「header + 调试层」实际高度 —— 聊天内容往下让位，绝不遮挡。
  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    const chatPanel = layer.closest<HTMLElement>(".openui-agent-thread-chat-panel");
    const header = layer.closest<HTMLElement>(".openui-agent-thread-header");
    if (!chatPanel || !header) return;
    const apply = () => {
      chatPanel.style.setProperty(
        "--openui-agent-floating-top",
        `${header.offsetHeight + layer.offsetHeight}px`,
      );
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(layer);
    observer.observe(header);
    return () => {
      observer.disconnect();
      chatPanel.style.removeProperty("--openui-agent-floating-top");
    };
  }, []);

  return (
    <div className="demo-debug-host">
      <div className="demo-debug-layer" ref={layerRef}>
        <div className="demo-debug-toolbar" role="toolbar" aria-label="LUI 调试开关">
          <button
            type="button"
            className={`demo-debug-chip${flags.dsl ? " demo-debug-chip--active" : ""}`}
            aria-pressed={flags.dsl}
            title="开启后，从下一次发送起，生成完成时对话内实时插入「📄 本轮生成的 DSL（实时终稿）」（关闭则不再出现）"
            onClick={() => setDebugFlag("dsl", !flags.dsl)}
          >
            DSL
          </button>
          <button
            type="button"
            className={`demo-debug-chip${flags.prompt ? " demo-debug-chip--active" : ""}`}
            aria-pressed={flags.prompt}
            title="开启后，从下一次发送起，每次请求发出的瞬间对话内实时插入「📋 本轮发送给 LLM 的提示词（实时）」（含 system 分节，关闭则不再出现）"
            onClick={() => setDebugFlag("prompt", !flags.prompt)}
          >
            Prompt
          </button>
        </div>
      </div>
    </div>
  );
}
