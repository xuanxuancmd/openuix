import { describe, expect, it } from "vitest";
import type { LibrarySpec } from "../../index";
import {
  buildContractSystemPrompt,
  compileContract,
  contractPromptOptions,
  toolSpecOf,
} from "../../index";
import { ticketsContract } from "./tickets";

const compiled = compileContract(ticketsContract);

const library: LibrarySpec = {
  root: "Stack",
  components: {
    Stack: { signature: "Stack(children?: Component[])", description: "Root" },
  },
};

function prompt(): string {
  return buildContractSystemPrompt(ticketsContract, compiled, library);
}

describe("toolSpecOf → official generateSystemPrompt (§6.2)", () => {
  it("renders the tool signature with input enums and the output shape", () => {
    const out = prompt();
    expect(out).toContain("Stack(children?: Component[])");
    expect(out).toContain(
      '- list_tickets(days: "7" | "30", status: "open" | "closed") → {rows: {title: string, day: string, amount: number, status: string}[], total: number}',
    );
    expect(out).toContain("  工单列表");
  });

  it("renders the default-values hint derived from outputSchema", () => {
    expect(prompt()).toContain('- list_tickets: `{"rows":[],"total":0}`');
  });

  it("keeps the official teaching sections (the value of feeding, not replacing)", () => {
    const out = prompt();
    expect(out).toContain("You are an AI assistant that responds using openui-lang");
    expect(out).toContain("## Query — Live Data Fetching");
    expect(out).toContain("## Data Workflow");
    expect(out).toContain("## Final Verification");
  });

  it("appends the contract rules after the official sections (§6.2.1)", () => {
    const out = prompt();
    expect(out).toContain(
      "数据层已由系统注入：不要输出任何 Query(...)、Mutation(...) 语句，也不要声明 $days、$status 等 $变量；直接引用已注入的变量与字段",
    );
    expect(out).toContain(
      "只允许引用这些字段路径，一字不差，不得增删改字母：data.rows.title | data.rows.day | data.rows.amount | data.rows.status | data.total",
    );
    expect(out).toContain("root = Stack(...) 必须是第一条语句（官方流式约定：UI 壳先出）");
    // rules land after the official Final Verification section — recency bias (§6.2.1)
    expect(out.indexOf("## Final Verification")).toBeLessThan(
      out.indexOf("只允许引用这些字段路径，一字不差"),
    );
  });

  it("injects the same-source tool example into ## Examples", () => {
    const out = prompt();
    expect(out).toContain(
      'data = Query("list_tickets", {days: $days, status: $status}, {"rows":[],"total":0}, 30)',
    );
    expect(out).toContain("data.rows.title");
  });

  it("never leaks backend names into the prompt (§6.1)", () => {
    const out = prompt();
    expect(out).not.toContain("subject");
    expect(out).not.toContain("created_at");
    expect(out).not.toContain("/api/v1/tickets");
  });

  it("uses the generic root rule when the library names no root", () => {
    const noRoot: LibrarySpec = {
      components: { Stack: { signature: "Stack(children?: Component[])" } },
    };
    const out = buildContractSystemPrompt(ticketsContract, compiled, noRoot);
    expect(out).toContain("root 语句必须是第一条语句（官方流式约定：UI 壳先出）");
    expect(out).not.toContain("root = Stack(...)");
  });
});

describe("contractPromptOptions (§6.2)", () => {
  it("returns the official feed: tools, flags, rules, examples", () => {
    const options = contractPromptOptions(ticketsContract, compiled, "Stack");
    expect(options.tools).toEqual([toolSpecOf(ticketsContract)]);
    expect(options.toolCalls).toBe(true);
    expect(options.bindings).toBe(true);
    expect(options.toolExamples).toEqual([compiled.toolExample]);
    const additionalRules = options.additionalRules ?? [];
    expect(additionalRules).toHaveLength(4);
    // the first three rules are library-independent; only the root rule takes the library root
    expect(additionalRules.slice(0, 3)).toEqual(compiled.additionalRules.slice(0, 3));
    expect(additionalRules[3]).toBe(
      "root = Stack(...) 必须是第一条语句（官方流式约定：UI 壳先出）",
    );
  });

  it("compiled.additionalRules matches contractRules without a library root", () => {
    expect(compiled.additionalRules).toEqual([
      "数据层已由系统注入：不要输出任何 Query(...)、Mutation(...) 语句，也不要声明 $days、$status 等 $变量；直接引用已注入的变量与字段",
      "只允许引用这些字段路径，一字不差，不得增删改字母：data.rows.title | data.rows.day | data.rows.amount | data.rows.status | data.total",
      "禁止使用后端字段名、近义词、缩写或复数变体；禁止编造工具名、接口地址、请求参数名",
      "root 语句必须是第一条语句（官方流式约定：UI 壳先出）",
    ]);
  });
});
