import { describe, expect, it } from "vitest";
import type { RestFetch, RestFetchResponse } from "../../index";
import { compileContract } from "../../index";
import { ticketsBackendResponse, ticketsContract } from "./tickets";

describe("compileContract (§5)", () => {
  const compiled = compileContract(ticketsContract);

  it("derives the member-access whitelist from the projection", () => {
    expect([...compiled.paths]).toEqual([
      "data.rows.title",
      "data.rows.day",
      "data.rows.amount",
      "data.rows.status",
      "data.total",
    ]);
  });

  it("derives the data-layer template: $declarations + Query with defaults and refresh", () => {
    expect(compiled.dataLayer).toBe(
      '$days = "7"\n$status = "open"\ndata = Query("list_tickets", {days: $days, status: $status}, {"rows":[],"total":0}, 30)',
    );
  });

  it("derives a same-source tool example", () => {
    expect(compiled.toolExample).toBe(
      'data = Query("list_tickets", {days: $days, status: $status}, {"rows":[],"total":0}, 30)\n// 合法字段引用：\ndata.rows.title\ndata.total',
    );
    expect(compiled.toolExamples).toEqual([compiled.toolExample]);
  });

  it("derives the fixture in the adapter's return shape", () => {
    expect(compiled.fixture).toEqual({
      rows: [
        { title: "title 1", day: "2026-01-01T00:00:00Z", amount: 1, status: "open" },
        { title: "title 2", day: "2026-01-02T00:00:00Z", amount: 2, status: "closed" },
      ],
      total: 2,
    });
  });

  it("accepts a curated fixture override (§10.2 richer sample data)", () => {
    const fixture = {
      rows: [{ title: "登录页白屏", day: "2026-12-25T09:12:00Z", amount: 1200, status: "open" }],
      total: 1,
    };
    expect(compileContract(ticketsContract, { fixture }).fixture).toBe(fixture);
  });

  it("refuses a fixture override whose key set drifts from the derived shape", () => {
    expect(() => compileContract(ticketsContract, { fixture: { rows: [] } })).toThrow(
      /Invalid contract fixture/,
    );
    expect(() =>
      compileContract(ticketsContract, { fixture: { rows: [], total: 0, extra: 1 } }),
    ).toThrow(/Invalid contract fixture/);
  });

  it("derives the validation rules (§5 R)", () => {
    expect(compiled.rules.tool).toBe("list_tickets");
    expect(compiled.rules.varName).toBe("data");
    expect(compiled.rules.rowKeys).toEqual(["title", "day", "amount", "status"]);
    expect([...compiled.rules.defaultsKeys]).toEqual(["rows", "total"]);
    expect(compiled.rules.refreshInterval).toBe(30);
    expect(compiled.rules.stateKeys).toEqual(["days", "status"]);
    expect(compiled.rules.aliases).toEqual(ticketsContract.aliases);
  });

  it("derives the ToolSpec from states and projection (§6.2)", () => {
    expect(compiled.toolSpec).toEqual({
      name: "list_tickets",
      description: "工单列表",
      inputSchema: {
        type: "object",
        properties: {
          days: { type: "string", enum: ["7", "30"] },
          status: { type: "string", enum: ["open", "closed"] },
        },
        required: ["days", "status"],
      },
      outputSchema: {
        type: "object",
        required: ["rows", "total"],
        properties: {
          rows: {
            type: "array",
            items: {
              type: "object",
              required: ["title", "day", "amount", "status"],
              properties: {
                title: { type: "string" },
                day: { type: "string" },
                amount: { type: "number" },
                status: { type: "string" },
              },
            },
          },
          total: { type: "number" },
        },
      },
      annotations: { readOnlyHint: true },
    });
  });

  it("generates adapter source carrying the y → x mapping", () => {
    expect(compiled.adapterSource).toContain("export async function list_tickets(args, token)");
    expect(compiled.adapterSource).toContain(
      'title: get(t, "subject"), // list[*].subject -> title',
    );
    expect(compiled.adapterSource).toContain(
      'day: get(t, "created_at"), // list[*].created_at -> day',
    );
    expect(compiled.adapterSource).toContain('total: get(j, "meta.total"), // meta.total -> total');
    expect(compiled.adapterSource).toContain(
      '"/api/v1/tickets" + (qs.toString() ? "?" + qs.toString() : "")',
    );
  });

  it("refuses to compile an invalid contract", () => {
    const bad = { ...ticketsContract, tool: "List-Tickets" };
    expect(() => compileContract(bad)).toThrow(/Invalid contract:.*tool/u);
  });
});

describe("compiled adapter (§5 A — the only y→x translation point)", () => {
  interface RecordedCall {
    url: string;
    init: { method: string; headers?: Record<string, string>; signal?: AbortSignal };
  }

  function stubFetch(response: () => Promise<unknown>, status = 200) {
    const calls: RecordedCall[] = [];
    const fetch: RestFetch = async (url, init) => {
      calls.push({ url, init });
      return { ok: status < 400, status, json: response };
    };
    return { calls, fetch };
  }

  it("fetches the REST endpoint and projects the backend response y → x", async () => {
    const { calls, fetch } = stubFetch(async () => ticketsBackendResponse);
    const compiled = compileContract(ticketsContract, { fetch });

    expect(await compiled.adapter({ days: "7", status: "open" }, "tok-1")).toEqual({
      rows: [
        { title: "登录页白屏", day: "2026-12-25T09:12:00Z", amount: 1200, status: "open" },
        { title: "导出超时", day: "2026-12-26T11:40:00Z", amount: 800, status: "closed" },
      ],
      total: 2,
    });
    expect(calls).toEqual([
      {
        url: "/api/v1/tickets?days=7&status=open",
        init: {
          method: "GET",
          headers: { Authorization: "Bearer tok-1" },
          signal: expect.any(AbortSignal) as AbortSignal,
        },
      },
    ]);
  });

  it("surfaces HTTP failures with the tool name", async () => {
    const { fetch } = stubFetch(async () => ({}), 500);
    const compiled = compileContract(ticketsContract, { fetch });
    await expect(compiled.adapter({ days: "7" })).rejects.toThrow("list_tickets http 500");
  });

  it("skips empty params and drops the query string when no param remains", async () => {
    const { calls, fetch } = stubFetch(async () => ({ list: [], meta: { total: 0 } }));
    const compiled = compileContract(ticketsContract, { fetch });

    expect(await compiled.adapter({ days: "7", status: "" })).toEqual({ rows: [], total: 0 });
    expect(calls[0]?.url).toBe("/api/v1/tickets?days=7");

    await compiled.adapter({ days: null, status: undefined });
    expect(calls[1]?.url).toBe("/api/v1/tickets");
  });

  it("sends no auth header without a token", async () => {
    const { calls, fetch } = stubFetch(async () => ticketsBackendResponse);
    const compiled = compileContract(ticketsContract, { fetch });
    await compiled.adapter({ days: "7" });
    expect(calls[0]?.init.headers).toBeUndefined();
  });
});

describe("RestFetchResponse stub typing sanity", () => {
  it("matches the runtime Response subset", async () => {
    const res: RestFetchResponse = {
      ok: true,
      status: 200,
      json: async () => ticketsBackendResponse,
    };
    expect(await res.json()).toBe(ticketsBackendResponse);
  });
});
