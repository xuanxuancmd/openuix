/**
 * 生成闭环（设计文档 v1.1 §9.1 全量重生成模式）：
 *
 *   LLM 原始输出
 *     → stripDataLayer     防御性剥离越权数据层（$声明 / Query / Mutation）
 *     → repair             S6 确定性修复先跑（别名表 + 编辑距离，能代码改的不耗模型）
 *     → validateLang       S5 白名单校验
 *     →（失败）反思回灌重试 ≤ maxRetry（默认 2；只带错误与白名单，不回带后端字段名）
 *     →（仍失败）阻断
 *     → 通过则拼接契约数据层模板为 fullDsl（root 保持首行，数据层紧随其后）。
 */
import {
  autoClose,
  parseExpression,
  repair,
  split,
  stripDataLayer,
  tokenize,
  validateLang,
  type Rules,
} from "@openuidev/lang-core";

export interface PipelineReport {
  /** 生成模式（MOCK 或真实 OpenAI 兼容接口）。 */
  mode: "mock" | "openai";
  /** 生成轮次：1 = 首轮通过；>1 表示经历了反思重试。 */
  rounds: number;
  /** 被剥离的越权数据层语句（如 ["$days", "data"]）。 */
  stripped: string[];
  /** 确定性修复项（"subject -> title"）。 */
  autoFixed: string[];
  /** repair 无法识别的字段（反思提示词里回灌）。 */
  unresolved: string[];
  /** 最终轮校验错误（成功时为空）。 */
  validationErrors: string[];
  /** true = 反思重试耗尽仍未通过，已阻断（无 fullDsl）。 */
  blocked: boolean;
}

export interface GenerateResult {
  ok: boolean;
  fullDsl: string | null;
  report: PipelineReport;
}

export type LlmMessages = Array<{ role: "system" | "user" | "assistant"; content: string }>;
export type LlmCall = (messages: LlmMessages) => Promise<string>;

export interface GenerateOptions {
  systemPrompt: string;
  userPrompt: string;
  /** 既有对话（user/assistant），置于 system 与本轮 user 之间。 */
  history: Array<{ role: "user" | "assistant"; content: string }>;
  rules: Rules;
  /** 契约派生的数据层模板（§5 D），通过后拼接为 fullDsl。 */
  dataLayer: string;
  /** LLM（或 MOCK）调用器。 */
  call: LlmCall;
  /** 反思重试上限，默认 2（§9.1 三条纪律之"上限 2 次"）。 */
  maxRetry?: number;
  mode: "mock" | "openai";
}

/** 用官方 tokenize/split/parseExpression 数出将被剥离的越权数据层语句 id。 */
function unauthorizedStatements(raw: string): string[] {
  const { text } = autoClose(raw);
  const stmts = split(tokenize(text));
  const out: string[] = [];
  for (const stmt of stmts) {
    if (stmt.id.startsWith("$")) {
      out.push(stmt.id);
      continue;
    }
    const expr = parseExpression(stmt.tokens);
    if (expr.k === "Comp" && (expr.name === "Query" || expr.name === "Mutation")) out.push(stmt.id);
  }
  return out;
}

/** §9.1 反思回灌提示词：只含错误描述 + 白名单，绝不回带后端字段名。 */
function reflectionPrompt(
  errs: string[],
  fixed: string[],
  unresolved: string[],
  rules: Rules,
): string {
  return [
    "上次输出存在以下问题，请只修正这些问题后重新输出完整组件树：",
    ...errs.map((e) => `- ${e}`),
    `已自动修正：${fixed.join(", ") || "无"}`,
    `无法识别的字段：${unresolved.join(", ") || "无"}`,
    `允许的字段路径只有：${[...rules.paths].join(" | ")}`,
    "不要输出 Query、Mutation 或 $变量声明。root = Stack(...) 必须是第一条语句。",
  ].join("\n");
}

/**
 * 拼接契约数据层模板：root 保持首行、数据层紧随其后（§10.1 注释的推荐顺序）。
 * 完整解析下语句顺序无关（语言支持 hoisting），该顺序只为流式体验：UI 壳先出、
 * 数据层第二到，后续布局行流式到达时 `data.*` 引用即已可解析。
 */
function injectDataLayer(layout: string, dataLayer: string): string {
  const lines = layout.split("\n");
  const rootIdx = lines.findIndex((line) => /^\s*root\s*=/.test(line));
  if (rootIdx === -1) return `${layout}\n${dataLayer}`;
  const out = [...lines];
  out.splice(rootIdx + 1, 0, ...dataLayer.split("\n"));
  return out.join("\n");
}

/** 生成闭环主体。 */
export async function generateWithRepair(opts: GenerateOptions): Promise<GenerateResult> {
  const maxRetry = opts.maxRetry ?? 2;
  let messages: LlmMessages = [
    { role: "system", content: opts.systemPrompt },
    ...opts.history,
    { role: "user", content: opts.userPrompt },
  ];

  const report: PipelineReport = {
    mode: opts.mode,
    rounds: 0,
    stripped: [],
    autoFixed: [],
    unresolved: [],
    validationErrors: [],
    blocked: true,
  };

  for (let round = 0; round <= maxRetry; round++) {
    report.rounds = round + 1;
    const raw = await opts.call(messages);

    const stripped = unauthorizedStatements(raw); // 展示用：先数出越权语句
    if (stripped.length > 0) report.stripped = stripped;

    const layoutOnly = stripDataLayer(raw); // 1) 剥离越权数据层
    const rep = repair(layoutOnly, opts.rules); // 2) 确定性修复先跑
    report.autoFixed = rep.fixed;
    report.unresolved = rep.unresolved;

    const v = validateLang(rep.dsl, opts.rules); // 3) 白名单校验
    if (v.ok) {
      // 4) 拼接契约数据层模板（root 保持首行，数据层紧随其后）
      return {
        ok: true,
        fullDsl: injectDataLayer(rep.dsl, opts.dataLayer),
        report: { ...report, blocked: false },
      };
    }

    report.validationErrors = v.errs;
    if (round < maxRetry) {
      // 反思回灌（只带错误 + 白名单）
      messages = [
        ...messages,
        { role: "assistant", content: raw },
        { role: "user", content: reflectionPrompt(v.errs, rep.fixed, rep.unresolved, opts.rules) },
      ];
    }
  }

  // 5) 阻断（S8）：不产出 fullDsl
  return { ok: false, fullDsl: null, report };
}
