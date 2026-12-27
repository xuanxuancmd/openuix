"use client";

/**
 * 契约管线时间线（自定义 components.ToolCallTimeline）。
 *
 * 官方默认时间线把"思考文本"收进 Behind the scenes 折叠卡；本 demo 的
 * autoFixed 修复说明是核心演示点，需要常驻可见。做法：
 *   - 文本行（pipeline-summary 摘要）提升为常驻样式块；
 *   - 其余（contract_pipeline 工具卡片，含完整报告）仍交给官方 ToolCallTimeline。
 */
import { ToolCallTimeline, type ToolCallTimelineComponent, type TimelineStep } from "@openuidev/react-ui";

type TextStep = Extract<TimelineStep, { type: "text" }>;

export const PipelineTimeline: ToolCallTimelineComponent = ({ activities, steps, isLast, awaitingResponse }) => {
  const textRows = steps.filter((s): s is TextStep => s.type === "text" && s.text.trim().length > 0);
  if (activities.length === 0 && textRows.length === 0) return null;

  return (
    <>
      {textRows.length > 0 && (
        <div className="demo-pipeline-note" role="status">
          {textRows.map((row) => (
            <p key={row.id}>{row.text}</p>
          ))}
        </div>
      )}
      <ToolCallTimeline
        activities={activities}
        isLast={isLast}
        awaitingResponse={awaitingResponse}
        forceDefault
      />
    </>
  );
};
