import { describe, expect, it } from "vitest";
import {
  checkBinding,
  compileContract,
  extractMemberPaths,
  parse,
  validateLang,
} from "../../index";
import type { ParamMap } from "../../parser";
import { ticketsContract } from "./tickets";

const compiled = compileContract(ticketsContract);
const rules = compiled.rules;

const layout = [
  "root = Stack([title, tbl])",
  'title = TextContent("工单看板", "large-heavy")',
  'tbl = Table([Col("标题", data.rows.title), Col("金额", data.rows.amount, "number")])',
].join("\n");

describe("extractMemberPaths (§8.1 — AST-level extraction)", () => {
  it("collects paths from statements, intermediate prefixes included (walkAST pre-order)", () => {
    expect(
      extractMemberPaths('tbl = Table([Col("标题", data.rows.title)])\nn = data.total'),
    ).toEqual(["data.rows.title", "data.rows", "data.total"]);
  });

  it("never collects same-shaped text inside string literals or comments", () => {
    expect(extractMemberPaths('t = TextContent("data.rows.subject")')).toEqual([]);
    expect(extractMemberPaths('// data.rows.subject\nt = TextContent("hi")')).toEqual([]);
  });

  it("collects paths from a bare expression text (dataSources prop exprs)", () => {
    expect(extractMemberPaths("data.rows.title")).toEqual(["data.rows.title", "data.rows"]);
  });

  it("treats indexed access on a whitelisted array as the base path", () => {
    expect(extractMemberPaths("data.rows[0].title")).toEqual(["data.rows.title", "data.rows"]);
  });
});

describe("validateLang (§8.1)", () => {
  it("accepts the layout plus the injected data layer (publish gate, §10.3)", () => {
    expect(validateLang(`${layout}\n${compiled.dataLayer}`, rules)).toEqual({ ok: true, errs: [] });
  });

  it("accepts the data layer on its own", () => {
    expect(validateLang(compiled.dataLayer, rules).ok).toBe(true);
  });

  it("flags member paths outside the whitelist", () => {
    const v = validateLang('tbl = Table([Col("标题", data.rows.subject)])', rules);
    expect(v.ok).toBe(false);
    expect(v.errs).toContain("非法字段路径: data.rows.subject");
  });

  it("flags unknown intermediate segments, not just leaves", () => {
    const v = validateLang("t = TextContent(data.rowz.title)", rules);
    expect(v.errs).toEqual(
      expect.arrayContaining(["非法字段路径: data.rowz", "非法字段路径: data.rowz.title"]),
    );
  });

  it("never flags same-shaped text inside string literals (the v1.0 regex bug)", () => {
    expect(validateLang('t = TextContent("data.rows.subject")', rules)).toEqual({
      ok: true,
      errs: [],
    });
  });

  it("allows structural prefixes of whitelisted paths (data.rows for @Filter/@Each)", () => {
    expect(validateLang('n = @Count(@Filter(data.rows, "status", "==", "open"))', rules).ok).toBe(
      true,
    );
  });

  it("treats indexed access on a whitelisted array as the base path", () => {
    expect(validateLang("t = TextContent(data.rows[0].title)", rules).ok).toBe(true);
    expect(validateLang("t = TextContent(data.rows[0].priority)", rules).errs).toContain(
      "非法字段路径: data.rows.priority",
    );
  });

  it("flags $declarations outside the contract states", () => {
    const v = validateLang('$priority = "high"\nt = TextContent("hi")', rules);
    expect(v.errs).toContain("禁止自行声明状态变量: $priority");
  });

  it("flags a Query with a foreign tool name", () => {
    const v = validateLang(
      'data = Query("get_orders", {days: $days, status: $status}, {"rows":[],"total":0}, 30)',
      rules,
    );
    expect(v.errs).toContain("Query 工具名与契约不一致: get_orders 应为 list_tickets");
  });

  it("flags a Query whose args drift from the contract states", () => {
    const v = validateLang(
      'data = Query("list_tickets", {days: $days, status: $status, limit: 10}, {"rows":[],"total":0}, 30)',
      rules,
    );
    expect(v.errs).toContain("Query 参数不在契约 states 中: limit");
  });

  it("flags a Query whose defaults keys drift from the contract", () => {
    const v = validateLang(
      'data = Query("list_tickets", {days: $days, status: $status}, {rows: []}, 30)',
      rules,
    );
    expect(v.errs).toContain("Query defaults 缺少键: total");
    const extra = validateLang(
      'data = Query("list_tickets", {days: $days, status: $status}, {"rows":[],"total":0,"extra":1}, 30)',
      rules,
    );
    expect(extra.errs).toContain("Query defaults 键不在契约中: extra");
  });

  it("flags missing and mismatched refresh intervals", () => {
    const missing = validateLang(
      'data = Query("list_tickets", {days: $days, status: $status}, {"rows":[],"total":0})',
      rules,
    );
    expect(missing.errs).toContain("Query 缺少轮询周期（应为 30）");
    const wrong = validateLang(
      'data = Query("list_tickets", {days: $days, status: $status}, {"rows":[],"total":0}, 60)',
      rules,
    );
    expect(wrong.errs).toContain("轮询周期与契约不一致: 60 应为 30");
  });

  it("flags model-written Mutation statements", () => {
    const v = validateLang('m = Mutation("close_ticket", {id: "1"})', rules);
    expect(v.errs).toContain("禁止自行编写 Mutation 数据层: m");
  });

  it("flags Query/Mutation calls nested inside expressions", () => {
    const v = validateLang('x = Stack([Query("list_tickets")])', rules);
    expect(v.errs).toContain("禁止在表达式中嵌套 Query 调用: x");
  });

  it("flags a non-literal tool name", () => {
    const v = validateLang(
      'name = "list_tickets"\ndata = Query(name, {days: $days, status: $status}, {"rows":[],"total":0}, 30)',
      rules,
    );
    expect(v.errs).toContain('Query 工具名必须是字符串字面量 "list_tickets": data');
  });
});

describe("checkBinding (§12.1 — official dataSources view)", () => {
  const schema: ParamMap = new Map([
    ["TextContent", { params: [{ name: "text", required: true }] }],
  ]);

  it("reports unresolved references from the parser", () => {
    const result = parse("root = TextContent(missing)", schema);
    expect(result.meta.unresolved).toContain("missing");
    expect(checkBinding(result, rules)).toContain("未定义引用: missing");
  });

  it("reports whitelist misses per component prop", () => {
    const result = parse("root = TextContent(data.rows.subject)", schema);
    const errs = checkBinding(result, rules);
    expect(errs).toContain("未定义引用: data");
    expect(errs).toContain("非法字段路径 data.rows.subject（root.text）");
  });

  it("returns empty for a bound-clean parse", () => {
    const result = parse('root = TextContent("工单看板")', schema);
    expect(checkBinding(result, rules)).toEqual([]);
  });
});
