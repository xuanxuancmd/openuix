/**
 * 「最新草稿 DSL」提取（client 侧共享 util）—— 右侧画布（DraftCanvas）的草稿数据源。
 *
 * 从线程消息里取最新一段"像 OpenUI Lang"的 assistant 内容：倒序扫描，
 * 跳过协议标记（parseMessage）后仍含 `root =` 行即视为草稿 DSL。生成期间
 * assistant 消息随流增长，本函数每帧重算即可得到"实时生长"的草稿文本。
 *
 * 本函数原为 DraftCanvas.tsx 内部实现（chat-ux 修复轮引入），lui-toggles 轮
 * 提取为共享 util；本轮（chat-debug-inline）画布回到唯一消费方 —— LUI 的
 * DSL 调试内容改为对话内消息（route.ts 的 dsl-debug，正文逐行加 `│ ` 前缀，
 * 不会命中 ROOT_LINE 判定），DebugInspector 不再本地读草稿。
 *
 * 画布防污染（chat-debug-inline）：route.ts 的 prompt-debug / dsl-debug 调试消息
 * 与程序消息同走 assistant + `]]>openui:content` 通道，其正文虽因逐行 `│ `
 * 前缀不含"行首 root ="（不会命中下方 ROOT_LINE），仍按**首行标题前缀**显式
 * 跳过 —— 双保险，且把"调试消息不驱动画布"的契约写死在画布提取处：画布只由
 * generating-raw / generated-dsl 驱动。标题字符串与 route.ts 的
 * PROMPT_DEBUG_TITLE / DSL_DEBUG_TITLE 必须同步修改（故意不含"（实时）"尾巴，
 * 前缀匹配即可命中）。
 */
import { parseMessage } from "@openuidev/react-lang";
import type { Message } from "@openuidev/react-ui";

/** "像 Lang"的判据：跳过协议标记后的内容里出现 `root =` 行（允许缩进）。 */
const ROOT_LINE = /(^|\n)\s*root\s*=/;

/** 对话内调试消息的首行标题前缀（route.ts 的 prompt-debug / dsl-debug）——跳过，不驱动画布。 */
const DEBUG_TITLES = ["📋 本轮发送给 LLM 的提示词", "📄 本轮生成的 DSL"];

/**
 * 从线程消息里取最新一段"像 Lang"的 assistant 内容（跳过协议标记后仍含 root =）。
 * 没有任何草稿时返回 null。
 */
export function extractLatestDsl(messages: Message[]): string | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (!message || message.role !== "assistant") continue;
    const raw = typeof message.content === "string" ? message.content : "";
    const content = parseMessage(raw).content;
    // 调试消息（📋 提示词预览 / 📄 终稿展示）只进对话不进画布：只跳"以此开头"的，
    // 正常程序正文（root = 开头）与模型普通文本不受影响。
    if (DEBUG_TITLES.some((title) => content.startsWith(title))) continue;
    if (ROOT_LINE.test(content)) return content.trim();
  }
  return null;
}
