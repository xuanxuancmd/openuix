#!/usr/bin/env node
// demo/e2e.mjs —— 端到端验证（t7 + 双场景扩展）：生成→校验修复→固化→收藏页动态刷新全链路。
//
// 验证链路（对齐任务契约，全部 headless、零第三方依赖）：
//   A. 构建准备：pnpm --filter @openuidev/lang-core run build（源码版契约模块可用）
//   B. demo/backend：响应形状（backendSchema）/ days+status 过滤 / 时变性（两次调用不同）
//      B2. 营收端点：/api/v1/revenue 严格形状 / months+segment 过滤 / 400 / 时变
//   C. demo/frontend（next dev + MOCK_LLM）：POST /api/chat → SSE 断言 fullDsl
//      （仅白名单字段、修复演示生效）；lang-core validateLang 复核白名单
//      C2. 营收场景（scenario=revenue）：同一管线生成多图表 DSL
//      （LineChart/BarChart/PieChart+Slice/KPI/Table/Select/@Run），autoFixed rev_amount→revenue
//   D. 固化闸门（正例 + 409/422 负例）+ GET /api/published 收藏列表
//      D2. 营收固化：正确指纹 201 + 用工单指纹提交营收 DSL → 409（按 DSL 工具名路由契约）
//   E. 收藏页数据路径：契约适配器（compileContract + 注入 fetch）经计数代理真实命中
//      demo/backend → 投影形状（rows[].title/day/amount/status + total）；两次取数断言数据变化
//      E2. 营收适配器：投影 rows[].month/segment/region/revenue/orders + 标量汇总、
//          两次取数数据变化、收藏页 SSR 含「工具 list_revenue」路由徽标
//   F. 全新启动冒烟（README 标准命令冷启动 + 健康检查 + 干净关闭，端口零残留）
//   G. 模拟数据自动识别（本次新增）：/api/scenarios 发现 inventory → 场景切换器
//      三场景 → 未知场景 400 → inventory 生成仅白名单字段且 validateLang 过 →
//      固化 → 大屏经适配器命中 /api/v1/mock/list_inventory 真实数据 →
//      修改 mock JSON 文件后下一取数反映变化（热更新证明）
//
// 端口：默认 3000（前台）/ 3999（后台）/ 3998（计数代理），可用环境变量覆盖 ——
//   E2E_FRONTEND_PORT / E2E_BACKEND_PORT / E2E_PROXY_PORT（不传即默认，行为不变）。
//   3000/3999 被常驻服务占用时：$env:E2E_FRONTEND_PORT="3001"; $env:E2E_BACKEND_PORT="4001";
//   $env:E2E_PROXY_PORT="4002"; node demo/e2e.mjs —— 绝不 kill 非本脚本启动的进程。
//
// 输出：demo/e2e-report.md【追加新章节，不重写既有内容】（含用户人工验证清单）；
// 全部通过退出码 0。只读写验证产物（e2e-report.md / e2e-logs / .data 临时态），
// 不修改任何实现代码。

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url)); // demo/
const REPO = path.resolve(HERE, "..");
const FRONTEND_DIR = path.join(HERE, "frontend");
const BACKEND_SCRIPT = path.join(HERE, "backend", "server.mjs");
const LOG_DIR = path.join(HERE, "e2e-logs");
const REPORT_FILE = path.join(HERE, "e2e-report.md");
const LANG_CORE_DIST = path.join(FRONTEND_DIR, "node_modules", "@openuidev", "lang-core", "dist", "index.mjs");
const CONTRACT_JSON = path.join(FRONTEND_DIR, "contracts", "tickets.contract.json");
const REVENUE_CONTRACT_JSON = path.join(FRONTEND_DIR, "contracts", "revenue.contract.json");
const INVENTORY_CONTRACT_JSON = path.join(FRONTEND_DIR, "contracts", "inventory.contract.json");

// ─── 端口（env 可覆盖；默认值与旧行为完全一致） ─────────────────────────────
function readPortEnv(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isInteger(n) && n > 0 && n <= 65535 ? n : fallback;
}

const FRONTEND_PORT = readPortEnv("E2E_FRONTEND_PORT", 3000);
const BACKEND_PORT = readPortEnv("E2E_BACKEND_PORT", 3999);
const PROXY_PORT = readPortEnv("E2E_PROXY_PORT", 3998);
const BACKEND_BASE = `http://127.0.0.1:${BACKEND_PORT}`;
const PROXY_BASE = `http://127.0.0.1:${PROXY_PORT}`;
const TICK_MS = 800; // 数据演化加速（README 默认 5000）；等待 3.5s ≈ ≥4 个 tick
// Next 16 的 dev 锁按项目目录互斥（存于 distDir/dev）：同目录第二个 dev server
// 必须换 distDir 才能启动。e2e 固定用独立 distDir，绝不触碰默认 .next/
//（可能正被其他常驻 dev 服务使用），结束后只清理自己的 distDir。
const FRONTEND_DIST_DIR = ".next-e2e";

// ─── 基础工具 ────────────────────────────────────────────────────────────────

const results = [];
const snippets = {};
let currentSection = "";

function section(name) {
  currentSection = name;
  console.log(`\n[e2e] ===== ${name} =====`);
}

function check(name, ok, note = "") {
  results.push({ section: currentSection, name, ok, note });
  console.log(`[e2e]   ${ok ? "PASS" : "FAIL"}  ${name}${note ? `  :: ${note}` : ""}`);
  if (!ok) throw new Error(`断言失败: ${name}${note ? ` — ${note}` : ""}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchJson(url, opts = {}) {
  const res = await fetch(url, { signal: AbortSignal.timeout(opts.timeoutMs ?? 30_000), ...opts });
  const body = await res.json().catch(() => null);
  return { status: res.status, body };
}

function run(cmd, args, { cwd = REPO, env, timeoutMs = 300_000 } = {}) {
  const r = spawnSync(cmd, args, {
    cwd,
    env: env ?? process.env,
    shell: true,
    encoding: "utf8",
    timeout: timeoutMs,
  });
  return { code: r.status, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
}

function tcpOpen(port, host = "127.0.0.1") {
  return new Promise((resolve) => {
    const s = net.connect({ port, host, timeout: 1500 });
    s.on("connect", () => {
      s.destroy();
      resolve(true);
    });
    s.on("error", () => resolve(false));
    s.on("timeout", () => {
      s.destroy();
      resolve(false);
    });
  });
}

async function waitForPortFree(port, timeoutMs = 20_000, label = `port ${port}`) {
  const t0 = Date.now();
  while (await tcpOpen(port)) {
    if (Date.now() - t0 > timeoutMs) return false;
    await sleep(400);
  }
  return true;
}

function killTree(pid) {
  if (!pid) return;
  try {
    spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", shell: true });
  } catch {
    /* already gone */
  }
}

const children = [];

function startNode(args, { env, logName }) {
  fs.mkdirSync(LOG_DIR, { recursive: true });
  const logStream = fs.createWriteStream(path.join(LOG_DIR, logName), { flags: "w" });
  const child = spawn(process.execPath, args, { cwd: REPO, env: { ...process.env, ...env } });
  child.stdout.pipe(logStream);
  child.stderr.pipe(logStream);
  children.push({ child, name: logName });
  return child;
}

function startShell(cmd, args, { env, logName, cwd = REPO }) {
  fs.mkdirSync(LOG_DIR, { recursive: true });
  const logStream = fs.createWriteStream(path.join(LOG_DIR, logName), { flags: "w" });
  const child = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, shell: true });
  child.stdout?.pipe(logStream);
  child.stderr?.pipe(logStream);
  children.push({ child, name: logName });
  return child;
}

async function stopAll() {
  for (const { child } of children) killTree(child.pid);
  children.length = 0;
  await waitForPortFree(FRONTEND_PORT);
  await waitForPortFree(BACKEND_PORT);
}

// ─── projectionHash（与 demo/frontend/src/lib/contract.ts 同算法） ────────────

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function fnv1a(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

// ─── 主流程 ─────────────────────────────────────────────────────────────────

/** POST /api/chat（AG-UI SSE）→ 事件/分段/工具结果 解析（工单与营收场景共用）。 */
async function postChat(base, prompt, scenario) {
  const chatRes = await fetch(`${base}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...(scenario ? { scenario } : {}),
      messages: [{ role: "user", content: prompt }],
    }),
    signal: AbortSignal.timeout(240_000),
  });
  const raw = await chatRes.text();
  const events = [];
  for (const block of raw.split("\n\n")) {
    for (const line of block.split("\n")) {
      if (line.startsWith("data: ")) {
        try {
          events.push(JSON.parse(line.slice(6)));
        } catch {
          /* ignore */
        }
      }
    }
  }
  const segments = {};
  let currentId = null;
  for (const e of events) {
    if (e.type === "TEXT_MESSAGE_START") {
      currentId = e.messageId;
      segments[currentId] = "";
    } else if (e.type === "TEXT_MESSAGE_CHUNK" && currentId) {
      segments[currentId] += e.delta;
    } else if (e.type === "TEXT_MESSAGE_END") {
      currentId = null;
    }
  }
  const toolResults = events.filter((e) => e.type === "TOOL_CALL_RESULT").map((e) => e.content);
  return { ok: chatRes.status === 200 && (chatRes.headers.get("content-type") ?? "").includes("text/event-stream"), events, segments, toolResults };
}

async function main() {
  const startedAt = new Date();
  const contract = JSON.parse(fs.readFileSync(CONTRACT_JSON, "utf8"));
  const myHash = fnv1a(canonicalJson(contract.projection));
  const revenueContract = JSON.parse(fs.readFileSync(REVENUE_CONTRACT_JSON, "utf8"));
  const myRevenueHash = fnv1a(canonicalJson(revenueContract.projection));
  const inventoryContract = JSON.parse(fs.readFileSync(INVENTORY_CONTRACT_JSON, "utf8"));
  const myInventoryHash = fnv1a(canonicalJson(inventoryContract.projection));

  // .data 备份（若有历史数据，结束后原样恢复）
  const dataDir = path.join(FRONTEND_DIR, ".data");
  const dataBak = `${dataDir}.t7-bak`;
  const hadData = fs.existsSync(dataDir);
  if (hadData) fs.renameSync(dataDir, dataBak);
  fs.rmSync(dataDir, { recursive: true, force: true });

  let frontendBase = null; // 冒烟与主链路各自解析（127.0.0.1 / localhost）
  let record = null;
  let revRecord = null;
  let invRecord = null;

  try {
    // ══ A. 构建准备 ══════════════════════════════════════════════════════
    section("A. 构建准备（pnpm --filter @openuidev/lang-core run build）");
    check(
      `${FRONTEND_PORT}/${BACKEND_PORT}/${PROXY_PORT} 端口空闲（无残留进程）`,
      !((await tcpOpen(FRONTEND_PORT)) || (await tcpOpen(BACKEND_PORT)) || (await tcpOpen(PROXY_PORT))),
      `env 覆盖：E2E_FRONTEND_PORT=${FRONTEND_PORT} E2E_BACKEND_PORT=${BACKEND_PORT} E2E_PROXY_PORT=${PROXY_PORT}`,
    );
    check("demo/frontend 依赖已安装（node_modules/@openuidev/lang-core link 可用）", fs.existsSync(LANG_CORE_DIST), LANG_CORE_DIST);
    const build = run("pnpm", ["--filter", "@openuidev/lang-core", "run", "build"]);
    check("pnpm --filter @openuidev/lang-core run build 退出码 0", build.code === 0, build.out.trim().split("\n").slice(-2).join(" | "));

    const { compileContract, validateLang } = await import(pathToFileURL(LANG_CORE_DIST).href);
    const compiled = compileContract(contract);
    const revenueCompiled = compileContract(revenueContract);
    const inventoryCompiled = compileContract(inventoryContract);

    // ══ B. demo/backend ═════════════════════════════════════════════════
    section(`B. demo/backend（TICK_MS=${TICK_MS} 加速演化）`);
    startNode([BACKEND_SCRIPT], { env: { PORT: String(BACKEND_PORT), TICK_MS: String(TICK_MS) }, logName: "backend-main.log" });
    {
      const t0 = Date.now();
      while (!(await tcpOpen(BACKEND_PORT))) {
        if (Date.now() - t0 > 20_000) check(`demo/backend 启动监听 ${BACKEND_PORT}`, false, "20s 内未监听");
        await sleep(300);
      }
      check(`demo/backend 启动监听 ${BACKEND_PORT}`, true);
    }
    const svc = await fetchJson(`${BACKEND_BASE}/`);
    check("GET / 服务自描述 200", svc.status === 200 && svc.body?.service === "ticket-system-demo", JSON.stringify(svc.body).slice(0, 120));

    const ids = (j) => j.body.list.map((t) => t.id);
    const shapeOk = (j, label) => {
      check(`${label}: 顶层键严格 {list,meta}`, Object.keys(j.body).sort().join(",") === "list,meta");
      check(`${label}: meta.total === list.length`, j.body.meta.total === j.body.list.length, `total=${j.body.meta.total} len=${j.body.list.length}`);
      for (const [i, t] of j.body.list.entries()) {
        if (Object.keys(t).sort().join(",") !== "amount,created_at,id,status,subject") {
          check(`${label}: 工单键严格 5 字段（第 ${i} 条）`, false, Object.keys(t).join(","));
          return false;
        }
        if (!/^TCK-\d{4,}$/.test(t.id) || !Number.isFinite(Date.parse(t.created_at)) || typeof t.amount !== "number" || !["open", "closed"].includes(t.status)) {
          check(`${label}: 工单字段类型合法（第 ${i} 条）`, false, JSON.stringify(t));
          return false;
        }
      }
      check(`${label}: 工单键严格 {id,subject,created_at,amount,status} 且类型合法`, true);
      const times = j.body.list.map((t) => Date.parse(t.created_at));
      check(`${label}: list 按 created_at 倒序`, times.every((v, i) => i === 0 || times[i - 1] >= v));
      return true;
    };

    const all = await fetchJson(`${BACKEND_BASE}/api/v1/tickets`);
    const open = await fetchJson(`${BACKEND_BASE}/api/v1/tickets?status=open`);
    const closed = await fetchJson(`${BACKEND_BASE}/api/v1/tickets?status=closed`);
    const d1 = await fetchJson(`${BACKEND_BASE}/api/v1/tickets?days=1`);
    const d7 = await fetchJson(`${BACKEND_BASE}/api/v1/tickets?days=7`);
    const combo = await fetchJson(`${BACKEND_BASE}/api/v1/tickets?days=7&status=open`);
    shapeOk(all, "GET /api/v1/tickets");
    shapeOk(combo, "GET /api/v1/tickets?days=7&status=open");

    const asSet = (a) => new Set(a);
    check("status 过滤真实生效：open 与 closed 不相交且并集 = 全量", asSet([...ids(open), ...ids(closed)]).size === ids(open).length + ids(closed).length && ids(open).length + ids(closed).length === ids(all).length, `open=${ids(open).length} closed=${ids(closed).length} all=${ids(all).length}`);
    check("open 视图全部 status=open", open.body.list.every((t) => t.status === "open"));
    check("days 窗口嵌套：days=1 ⊆ days=7 ⊆ 全量", ids(d1).every((id) => ids(d7).includes(id)) && ids(d7).every((id) => ids(all).includes(id)), `d1=${ids(d1).length} d7=${ids(d7).length} all=${ids(all).length}`);
    check("组合过滤 = days ∩ status 交集", asSet(ids(combo)).size === [...ids(d7)].filter((id) => ids(open).includes(id)).length && ids(combo).length === [...ids(d7)].filter((id) => ids(open).includes(id)).length, `combo=${ids(combo).length}`);

    const badDays = await fetchJson(`${BACKEND_BASE}/api/v1/tickets?days=0`);
    const badStatus = await fetchJson(`${BACKEND_BASE}/api/v1/tickets?status=OPEN`);
    check("days=0 → 400 invalid_parameter", badDays.status === 400 && badDays.body?.error?.code === "invalid_parameter");
    check("status=OPEN（大小写敏感）→ 400 invalid_parameter", badStatus.status === 400 && badStatus.body?.error?.code === "invalid_parameter");

    // ── B2. 营收端点（第二个示例场景）──
    const revAll = await fetchJson(`${BACKEND_BASE}/api/v1/revenue`);
    const revShapeOk = (j, label) => {
      check(`${label}: 顶层键严格 {records,meta}`, Object.keys(j.body).sort().join(",") === "meta,records");
      check(
        `${label}: meta 严格 {total_rows,total_revenue,total_orders,arpu} 且 total_rows === records.length`,
        Object.keys(j.body.meta).sort().join(",") === "arpu,total_orders,total_revenue,total_rows" && j.body.meta.total_rows === j.body.records.length,
        `total_rows=${j.body.meta.total_rows} len=${j.body.records.length}`,
      );
      const bad = j.body.records.find(
        (c) =>
          Object.keys(c).sort().join(",") !== "biz_line,ord_cnt,region_name,rev_amount,stat_month" ||
          !/^\d{4}-(0[1-9]|1[0-2])$/.test(c.stat_month) ||
          !["cloud", "hardware", "saas", "service"].includes(c.biz_line) ||
          !["华东", "华北", "华南", "西部"].includes(c.region_name) ||
          typeof c.rev_amount !== "number" ||
          !Number.isInteger(c.ord_cnt) ||
          c.ord_cnt < 1,
      );
      check(`${label}: 记录键严格 {stat_month,biz_line,region_name,rev_amount,ord_cnt} 且类型合法`, bad === undefined, JSON.stringify(bad));
      return true;
    };
    revShapeOk(revAll, "GET /api/v1/revenue");
    check(
      "营收无过滤: 网格完备（24 月 × 4 业务线 × 4 地区 = 384 行）",
      revAll.body.records.length === 384 && new Set(revAll.body.records.map((c) => c.stat_month)).size === 24,
      `len=${revAll.body.records.length}`,
    );

    const revCombo = await fetchJson(`${BACKEND_BASE}/api/v1/revenue?months=6&segment=saas`);
    revShapeOk(revCombo, "GET /api/v1/revenue?months=6&segment=saas");
    check(
      "营收过滤: months=6&segment=saas → 6 月 × 4 地区 = 24 行且全部 saas",
      revCombo.body.records.length === 24 &&
        revCombo.body.records.every((c) => c.biz_line === "saas") &&
        new Set(revCombo.body.records.map((c) => c.stat_month)).size === 6,
      `len=${revCombo.body.records.length}`,
    );
    const revBadMonths = await fetchJson(`${BACKEND_BASE}/api/v1/revenue?months=0`);
    const revBadSeg = await fetchJson(`${BACKEND_BASE}/api/v1/revenue?segment=SAAS`);
    check("营收 months=0 → 400 invalid_parameter", revBadMonths.status === 400 && revBadMonths.body?.error?.code === "invalid_parameter");
    check("营收 segment=SAAS（大小写敏感）→ 400 invalid_parameter", revBadSeg.status === 400 && revBadSeg.body?.error?.code === "invalid_parameter");

    const revT1 = await fetchJson(`${BACKEND_BASE}/api/v1/revenue?months=1`);
    const t1 = await fetchJson(`${BACKEND_BASE}/api/v1/tickets?days=7&status=open`);
    await sleep(3500); // ≥4 个 tick：每 tick 必增 1 张 open 工单 + 营收新订单/占比微移
    const t2 = await fetchJson(`${BACKEND_BASE}/api/v1/tickets?days=7&status=open`);
    const revT2 = await fetchJson(`${BACKEND_BASE}/api/v1/revenue?months=1`);
    check("时变性：两次调用 total 增长", t2.body.meta.total > t1.body.meta.total, `${t1.body.meta.total} → ${t2.body.meta.total}`);
    check("时变性：出现新工单 id（最新在前）", !ids(t1).includes(t2.body.list[0].id), `new=${t2.body.list[0].id}`);
    check("时变性：响应内容不同", JSON.stringify(t1.body) !== JSON.stringify(t2.body));
    snippets.backendTimeVary = `total ${t1.body.meta.total} → ${t2.body.meta.total}；新工单 ${t2.body.list[0].id}（subject=${t2.body.list[0].subject}）`;
    check(
      "营收时变性：当月 total_revenue 增长（新订单推高）",
      revT2.body.meta.total_revenue > revT1.body.meta.total_revenue,
      `${revT1.body.meta.total_revenue} → ${revT2.body.meta.total_revenue}`,
    );
    check("营收时变性：两次调用响应不同", JSON.stringify(revT1.body) !== JSON.stringify(revT2.body));
    snippets.revenueTimeVary = `当月 total_revenue ${revT1.body.meta.total_revenue} → ${revT2.body.meta.total_revenue}；arpu ${revT1.body.meta.arpu} → ${revT2.body.meta.arpu}`;

    // ══ C. demo/frontend（MOCK_LLM）══════════════════════════════════════
    section(`C. demo/frontend 启动（pnpm --dir demo/frontend dev，MOCK_LLM=1，端口 ${FRONTEND_PORT}）`);
    startShell("pnpm", ["--dir", "demo/frontend", "dev"], {
      env: { MOCK_LLM: "1", TICKET_BACKEND: BACKEND_BASE, PORT: String(FRONTEND_PORT), NEXT_DIST_DIR: FRONTEND_DIST_DIR },
      logName: "frontend-dev.log",
    });
    frontendBase = await (async () => {
      const t0 = Date.now();
      for (;;) {
        for (const base of [`http://127.0.0.1:${FRONTEND_PORT}`, `http://localhost:${FRONTEND_PORT}`]) {
          const r = await fetchJson(`${base}/api/published`, { timeoutMs: 8000 }).catch(() => null);
          if (r && r.status === 200 && r.body && Array.isArray(r.body.items)) return base;
        }
        if (Date.now() - t0 > 300_000) check("前端 dev 就绪（/api/published 200）", false, "300s 未就绪，见 e2e-logs/frontend-dev.log");
        await sleep(2000);
      }
    })();
    check("前端 dev 就绪（/api/published 200，冷启动 .data 为空）", true, frontendBase);

    const home = await fetch(`${frontendBase}/`, { signal: AbortSignal.timeout(120_000) });
    const homeHtml = await home.text();
    check("GET / 200", home.status === 200);
    check("首页 SSR 包含 demo-shell 布局根", homeHtml.includes("demo-shell"));
    check("首页 SSR 含双场景入口（工单看板 / 企业营收 BI）", homeHtml.includes("工单看板") && homeHtml.includes("企业营收 BI"));

    // POST /api/chat（MOCK_LLM 确定性生成 · 工单场景）
    const chatPrompt = "做一个工单看板：按时间范围和状态筛选，展示工单总数、未处理数量、金额明细";
    const chat = await postChat(frontendBase, chatPrompt);
    check("POST /api/chat 200（text/event-stream）", chat.ok);
    const { events, segments, toolResults } = chat;
    const summary = segments["pipeline-summary"] ?? "";
    const report = toolResults[0] ?? "";
    const fullDsl = segments["generated-dsl"] ?? "";
    snippets.chatReport = report;
    snippets.fullDsl = fullDsl;

    check("SSE 含 RUN_FINISHED 且无 RUN_ERROR", events.some((e) => e.type === "RUN_FINISHED") && !events.some((e) => e.type === "RUN_ERROR"));
    check("autoFixed 修复演示生效（summary：subject -> title）", summary.includes("autoFixed 修复 1 处（subject -> title）"), summary.replace(/\n/g, " · "));
    check("summary 报告越权数据层剥离 2 条", summary.includes("剥离 2 条越权数据层"), summary.replace(/\n/g, " · "));
    check("summary 校验通过（1 轮）", summary.includes("校验通过（1 轮）"));
    check("契约管线报告：autoFixed 确定性修复 1 处", report.includes("autoFixed 确定性修复：1 处（subject -> title）"));
    check("契约管线报告：剥离 $days、data 两条越权语句", report.includes("越权数据层剥离：2 条（$days、data）"));
    check("契约管线报告：validateLang 通过（0 错误）", report.includes("validateLang：通过（0 错误，共 1 轮生成）"));
    check("契约管线报告：contractVersion 3 + refreshInterval 30s", report.includes("contractVersion 3") && report.includes("refreshInterval 30s"));
    const reportedHash = (/projectionHash ([0-9a-f]+)/.exec(report)?.[1] ?? "");
    check("报告 projectionHash 与脚本独立计算一致", reportedHash === myHash, `report=${reportedHash} script=${myHash}`);

    check("fullDsl 已产出且 root 为首行", fullDsl.startsWith("root = "), fullDsl.split("\n")[0]);
    check("fullDsl 注入契约数据层模板（$声明 + Query + 30s 轮询）", fullDsl.includes('$days = "7"') && fullDsl.includes('$status = "open"') && fullDsl.includes(`data = Query("list_tickets", {days: $days, status: $status}, {"rows":[],"total":0}, 30)`));
    check("错误字段已修复：fullDsl 不含 data.rows.subject（后端字段名）", !fullDsl.includes("data.rows.subject"));
    check("fullDsl 含白名单字段引用 data.rows.title", fullDsl.includes("data.rows.title"));

    const v = validateLang(fullDsl, compiled.rules);
    check("lang-core validateLang(fullDsl) 通过（仅白名单字段，0 违规）", v.ok, v.errs.join("; "));

    // ── C2. 营收场景（scenario=revenue，同一契约管线零改动复用）──
    section("C2. 营收场景生成（POST /api/chat scenario=revenue，同一 compileContract + 官方 generateSystemPrompt 管线）");
    const revenuePrompt =
      "做一个企业营收 BI 大屏：按时间范围和业务线筛选，展示总营收、订单量、客单价、月度趋势、业务线对比和地区占比";
    const revChat = await postChat(frontendBase, revenuePrompt, "revenue");
    check("POST /api/chat（scenario=revenue）200（text/event-stream）", revChat.ok);
    const revSummary = revChat.segments["pipeline-summary"] ?? "";
    const revReport = revChat.toolResults[0] ?? "";
    const revFullDsl = revChat.segments["generated-dsl"] ?? "";
    snippets.revenueChatReport = revReport;
    snippets.revenueFullDsl = revFullDsl;

    check("营收 SSE 含 RUN_FINISHED 且无 RUN_ERROR", revChat.events.some((e) => e.type === "RUN_FINISHED") && !revChat.events.some((e) => e.type === "RUN_ERROR"));
    check("营收 autoFixed 修复演示生效（summary：rev_amount -> revenue）", revSummary.includes("autoFixed 修复 1 处（rev_amount -> revenue）"), revSummary.replace(/\n/g, " · "));
    check("营收 summary 报告越权数据层剥离 3 条", revSummary.includes("剥离 3 条越权数据层"), revSummary.replace(/\n/g, " · "));
    check("营收 summary 校验通过（1 轮）", revSummary.includes("校验通过（1 轮）"));
    check("营收契约管线报告：剥离 $months、$segment、datarevenue 三条越权语句", revReport.includes("越权数据层剥离：3 条（$months、$segment、datarevenue）"));
    check("营收契约管线报告：autoFixed 确定性修复 1 处（rev_amount -> revenue）", revReport.includes("autoFixed 确定性修复：1 处（rev_amount -> revenue）"));
    check("营收契约管线报告：validateLang 通过（0 错误）", revReport.includes("validateLang：通过（0 错误，共 1 轮生成）"));
    check(
      "营收契约管线报告：contractVersion 3 + refreshInterval 30s + tool list_revenue",
      revReport.includes("contractVersion 3") && revReport.includes("refreshInterval 30s") && revReport.includes("tool list_revenue"),
    );
    const reportedRevenueHash = (/projectionHash ([0-9a-f]+)/.exec(revReport)?.[1] ?? "");
    check("营收报告 projectionHash 与脚本独立计算一致", reportedRevenueHash === myRevenueHash, `report=${reportedRevenueHash} script=${myRevenueHash}`);

    check("营收 fullDsl 已产出且 root 为首行", revFullDsl.startsWith("root = "), revFullDsl.split("\n")[0]);
    check(
      "营收 fullDsl 注入契约数据层模板（$声明 + Query + 30s 轮询，变量名唯一化 datarevenue）",
      revFullDsl.includes('$months = "12"') &&
        revFullDsl.includes('$segment = "all"') &&
        revFullDsl.includes(`datarevenue = Query("list_revenue", {months: $months, segment: $segment}, {"rows":[],"totalRevenue":0,"totalOrders":0,"arpu":0}, 30)`),
    );
    check("营收错误字段已修复：fullDsl 不含 datarevenue.rows.rev_amount（后端字段名）", !revFullDsl.includes("datarevenue.rows.rev_amount"));
    check("营收 fullDsl 含白名单字段引用 datarevenue.rows.revenue / datarevenue.totalOrders / datarevenue.arpu", revFullDsl.includes("datarevenue.rows.revenue") && revFullDsl.includes("datarevenue.totalOrders") && revFullDsl.includes("datarevenue.arpu"));
    check(
      "营收 fullDsl 多图表组件齐备：LineChart+Series / BarChart / PieChart+Slice / Table+Col / Select 联动 / Button+@Run",
      revFullDsl.includes("LineChart(") &&
        revFullDsl.includes("BarChart(") &&
        revFullDsl.includes("PieChart(") &&
        revFullDsl.includes("Slice(") &&
        revFullDsl.includes("Series(") &&
        revFullDsl.includes("Table([") &&
        revFullDsl.includes('Select("months"') &&
        revFullDsl.includes('Select("segment"') &&
        revFullDsl.includes("Action([@Run(datarevenue)])") &&
        revFullDsl.includes("@Sum(datarevenue.rows.revenue)") &&
        revFullDsl.includes("@Avg(datarevenue.rows.revenue)") &&
        revFullDsl.includes("@Round("),
    );

    const rv = validateLang(revFullDsl, revenueCompiled.rules);
    check("lang-core validateLang(营收 fullDsl) 通过（仅白名单字段，0 违规）", rv.ok, rv.errs.join("; "));

    // ══ D. 固化（/api/publish + /api/published）═══════════════════════════
    section("D. 固化闸门（POST /api/publish）与收藏列表");
    const pubRes = await fetch(`${frontendBase}/api/publish`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dsl: fullDsl, title: "e2e 验证看板", contractVersion: contract.contractVersion, projectionHash: myHash }),
    });
    check("POST /api/publish（正确指纹）→ 201", pubRes.status === 201, `status=${pubRes.status}`);
    record = await pubRes.json();
    snippets.publishRecord = JSON.stringify(record);
    check("持久化 DSL 文本与提交值逐字一致", record.dsl === fullDsl);
    check("保存 contractVersion=3 + projectionHash", record.contractVersion === 3 && record.projectionHash === myHash);

    const wv = await fetch(`${frontendBase}/api/publish`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dsl: fullDsl, contractVersion: 2, projectionHash: myHash }),
    });
    check("错误 contractVersion → 409（S12 版本闸门）", wv.status === 409, (await wv.text()).slice(0, 120));
    const wh = await fetch(`${frontendBase}/api/publish`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dsl: fullDsl, contractVersion: 3, projectionHash: "deadbeef" }),
    });
    check("错误 projectionHash → 409（S12 指纹闸门）", wh.status === 409, (await wh.text()).slice(0, 120));
    const wi = await fetch(`${frontendBase}/api/publish`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        dsl: 'root = Stack([tbl])\ntbl = Table([Col("x", data.rows.hacker)])',
        contractVersion: 3,
        projectionHash: myHash,
      }),
    });
    check("非法字段路径 DSL → 422（S8 复检闸门）", wi.status === 422, (await wi.text()).slice(0, 160));

    const list = await fetchJson(`${frontendBase}/api/published`);
    check("GET /api/published 收藏列表可获取且仅含本次固化记录", list.status === 200 && list.body.items.length === 1 && list.body.items[0].id === record.id && list.body.items[0].dsl === fullDsl, `items=${list.body.items?.length}`);

    // ── D2. 营收固化（按 DSL 工具名路由契约）──
    section("D2. 营收固化闸门（按 DSL 工具名路由到 revenue 契约）");
    const revPubRes = await fetch(`${frontendBase}/api/publish`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dsl: revFullDsl, title: "e2e 营收 BI 看板", contractVersion: revenueContract.contractVersion, projectionHash: myRevenueHash }),
    });
    check("POST /api/publish（营收 DSL + 营收指纹）→ 201", revPubRes.status === 201, `status=${revPubRes.status}`);
    revRecord = await revPubRes.json();
    snippets.revenuePublishRecord = JSON.stringify(revRecord);
    check("营收持久化 DSL 文本与提交值逐字一致", revRecord.dsl === revFullDsl);
    check("营收保存 contractVersion=3 + 营收 projectionHash", revRecord.contractVersion === 3 && revRecord.projectionHash === myRevenueHash);

    const crossGate = await fetch(`${frontendBase}/api/publish`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dsl: revFullDsl, contractVersion: 3, projectionHash: myHash }),
    });
    check("营收 DSL 配工单指纹 → 409（S12 按 DSL 工具名路由到 revenue 契约后指纹不匹配）", crossGate.status === 409, (await crossGate.text()).slice(0, 120));

    const list2 = await fetchJson(`${frontendBase}/api/published`);
    check(
      "GET /api/published 收藏列表含两场景记录（工单 + 营收，新纪录在前）",
      list2.status === 200 &&
        list2.body.items.length === 2 &&
        list2.body.items[0].id === revRecord.id &&
        list2.body.items[0].dsl === revFullDsl &&
        list2.body.items.some((x) => x.id === record.id && x.dsl === fullDsl),
      `items=${list2.body.items?.length}`,
    );

    // ══ E. 收藏页数据路径（适配器真实命中后端 + 两次取数）══════════════════
    section("E. 收藏页数据路径（契约适配器 → 计数代理 → demo/backend）");
    const proxyRequests = [];
    const proxySockets = new Set();
    const proxy = http.createServer((req, res) => {
      proxyRequests.push(req.url);
      const up = http.get({ host: "127.0.0.1", port: BACKEND_PORT, path: req.url }, (ur) => {
        res.writeHead(ur.statusCode, ur.headers);
        ur.pipe(res);
      });
      up.on("error", (err) => {
        res.writeHead(502, { "content-type": "text/plain" });
        res.end(String(err));
      });
    });
    proxy.on("connection", (s) => {
      proxySockets.add(s);
      s.on("close", () => proxySockets.delete(s));
    });
    await new Promise((r) => proxy.listen(PROXY_PORT, "127.0.0.1", r));
    const closeProxy = () => {
      for (const s of proxySockets) s.destroy();
      proxy.closeIdleConnections?.();
      proxy.close();
    };

    const compiledBackend = compileContract(contract, {
      fetch: (url, init) => fetch(`${PROXY_BASE}${url}`, init),
    });
    const r1 = await compiledBackend.adapter({ days: "7", status: "open" });
    check("适配器返回投影形状 {rows,total}", Object.keys(r1).sort().join(",") === "rows,total", Object.keys(r1).join(","));
    check("rows 非空", Array.isArray(r1.rows) && r1.rows.length >= 1, `rows=${r1.rows?.length}`);
    const rowKeysOk = r1.rows.every((row) => Object.keys(row).sort().join(",") === "amount,day,status,title");
    const rowTypesOk = r1.rows.every(
      (row) => typeof row.title === "string" && row.title.length > 0 && Number.isFinite(Date.parse(row.day)) && typeof row.amount === "number" && row.status === "open",
    );
    check("rows[].title/day/amount/status（x 侧字段，且 status=open 过滤生效）", rowKeysOk && rowTypesOk, JSON.stringify(r1.rows[0]));
    check("投影结果零 y 侧字段（无 subject/created_at）", !JSON.stringify(r1).includes('"subject"') && !JSON.stringify(r1).includes('"created_at"'));
    check("total === rows.length（投影一致性）", r1.total === r1.rows.length, `total=${r1.total} rows=${r1.rows.length}`);
    check("适配器真实命中 demo/backend（代理观测到请求）", proxyRequests.includes("/api/v1/tickets?days=7&status=open"), proxyRequests.join(" | "));
    snippets.adapterFirst = JSON.stringify(r1).slice(0, 300);

    await sleep(3500); // ≥4 tick
    const r2 = await compiledBackend.adapter({ days: "7", status: "open" });
    check("周期取数：两次取数数据变化（响应不同）", JSON.stringify(r1) !== JSON.stringify(r2));
    check("周期取数：行数增长（后端时变）", r2.rows.length > r1.rows.length, `${r1.rows.length} → ${r2.rows.length}`);
    const maxDay = (r) => Math.max(...r.rows.map((x) => Date.parse(x.day)));
    check("周期取数：最新工单出现（max(day) 更晚）", maxDay(r2) > maxDay(r1));
    check("适配器两次取数均命中后端（代理计数 ≥2）", proxyRequests.filter((u) => u === "/api/v1/tickets?days=7&status=open").length >= 2, `count=${proxyRequests.length}`);
    snippets.adapterSecond = JSON.stringify(r2).slice(0, 300);
    snippets.proxyRequests = proxyRequests.join(" , ");

    const pageRes = await fetch(`${frontendBase}/published/${record.id}`, { signal: AbortSignal.timeout(120_000) });
    const pageHtmlRaw = await pageRes.text();
    const pageHtml = pageHtmlRaw.replace(/<!--(?:\s*|\$|\/\$|\$\?|\/\$\?)-->/g, ""); // React SSR 文本节点/Suspense 分隔注释（<!-- -->、<!--$--> 等）
    snippets.publishedPageHead = pageHtmlRaw.replace(/\s+/g, " ").slice(0, 800);
    check("GET /published/[id] 200", pageRes.status === 200);
    check(
      "收藏页 SSR 含标题 + 「最后刷新」角标 + 「轮询 30s」",
      pageHtml.includes("e2e 验证看板") && pageHtml.includes("最后刷新") && pageHtml.includes("轮询 30s"),
      `htmlLen=${pageHtmlRaw.length} 命中title=${pageHtml.includes("e2e 验证看板")}/最后刷新=${pageHtml.includes("最后刷新")}/轮询30s=${pageHtml.includes("轮询 30s")}`,
    );
    check("收藏页 SSR 含 REST 基址徽标（TICKET_BACKEND 注入）", pageHtml.includes(`REST ${BACKEND_BASE}`));
    const nf = await fetch(`${frontendBase}/published/nonexistent-id`, { signal: AbortSignal.timeout(60_000) });
    check("GET /published/不存在 → 404", nf.status === 404);

    // ── E2. 营收适配器（同一 compileContract 管线，另一份契约）──
    section("E2. 营收收藏页数据路径（契约适配器 → 计数代理 → demo/backend /api/v1/revenue）");
    const compiledRevenueBackend = compileContract(revenueContract, {
      fetch: (url, init) => fetch(`${PROXY_BASE}${url}`, init),
    });
    const rv1 = await compiledRevenueBackend.adapter({ months: "12", segment: "all" });
    check(
      "营收适配器返回投影形状 {rows,totalRevenue,totalOrders,arpu}",
      Object.keys(rv1).sort().join(",") === "arpu,rows,totalOrders,totalRevenue",
      Object.keys(rv1).join(","),
    );
    check("营收 rows 非空（12 月 × 4 业务线 × 4 地区 = 192 行）", Array.isArray(rv1.rows) && rv1.rows.length === 192, `rows=${rv1.rows?.length}`);
    const revRowKeysOk = rv1.rows.every((row) => Object.keys(row).sort().join(",") === "month,orders,region,revenue,segment");
    const revRowTypesOk = rv1.rows.every(
      (row) =>
        /^\d{4}-(0[1-9]|1[0-2])$/.test(row.month) &&
        ["cloud", "hardware", "saas", "service"].includes(row.segment) &&
        ["华东", "华北", "华南", "西部"].includes(row.region) &&
        typeof row.revenue === "number" &&
        Number.isInteger(row.orders) &&
        row.orders >= 1,
    );
    check("rows[].month/segment/region/revenue/orders（x 侧字段，网格完备）", revRowKeysOk && revRowTypesOk, JSON.stringify(rv1.rows[0]));
    check(
      "营收投影结果零 y 侧字段（无 stat_month/biz_line/region_name/rev_amount/ord_cnt）",
      !JSON.stringify(rv1).includes("stat_month") && !JSON.stringify(rv1).includes("biz_line") && !JSON.stringify(rv1).includes("region_name") && !JSON.stringify(rv1).includes("rev_amount") && !JSON.stringify(rv1).includes("ord_cnt"),
    );
    const rvSum = rv1.rows.reduce((s, x) => s + x.revenue, 0);
    const rvOrd = rv1.rows.reduce((s, x) => s + x.orders, 0);
    check("营收投影一致性：totalRevenue === Σrevenue（±0.05）", Math.abs(rv1.totalRevenue - rvSum) <= 0.05, `meta=${rv1.totalRevenue} Σ=${rvSum}`);
    check("营收投影一致性：totalOrders === Σorders", rv1.totalOrders === rvOrd, `meta=${rv1.totalOrders} Σ=${rvOrd}`);
    check("营收 ARPU === totalRevenue×10000/totalOrders（±0.05）", Math.abs(rv1.arpu - (rv1.totalRevenue * 10000) / rvOrd) <= 0.05, `arpu=${rv1.arpu}`);
    check("营收适配器真实命中 demo/backend（代理观测到请求）", proxyRequests.includes("/api/v1/revenue?months=12&segment=all"), proxyRequests.join(" | "));
    snippets.revenueAdapterFirst = JSON.stringify(rv1).slice(0, 300);

    const rvSeg = await compiledRevenueBackend.adapter({ months: "6", segment: "saas" });
    check(
      "营收适配器过滤真实生效：months=6&segment=saas → 24 行且全部 saas",
      rvSeg.rows.length === 24 && rvSeg.rows.every((x) => x.segment === "saas"),
      `rows=${rvSeg.rows.length}`,
    );
    check("营收适配器过滤请求被代理观测（/api/v1/revenue?months=6&segment=saas）", proxyRequests.includes("/api/v1/revenue?months=6&segment=saas"));

    await sleep(3500); // ≥4 tick：营收当前月新订单推高 + 地区占比微移
    const rv2 = await compiledRevenueBackend.adapter({ months: "12", segment: "all" });
    check("营收周期取数：两次取数数据变化（响应不同）", JSON.stringify(rv1) !== JSON.stringify(rv2));
    check("营收周期取数：当月营收增长（新订单推高）", rv2.totalRevenue > rv1.totalRevenue, `${rv1.totalRevenue} → ${rv2.totalRevenue}`);
    check("营收适配器两次取数均命中后端（代理计数 ≥2）", proxyRequests.filter((u) => u === "/api/v1/revenue?months=12&segment=all").length >= 2, `count=${proxyRequests.filter((u) => u.startsWith("/api/v1/revenue")).length}`);
    snippets.revenueAdapterSecond = JSON.stringify(rv2).slice(0, 300);

    const revPageRes = await fetch(`${frontendBase}/published/${revRecord.id}`, { signal: AbortSignal.timeout(120_000) });
    const revPageHtmlRaw = await revPageRes.text();
    const revPageHtml = revPageHtmlRaw.replace(/<!--(?:\s*|\$|\/\$|\$\?|\/\$\?)-->/g, "");
    snippets.revenuePublishedPageHead = revPageHtmlRaw.replace(/\s+/g, " ").slice(0, 800);
    check("GET /published/[营收 id] 200", revPageRes.status === 200);
    check(
      "营收收藏页 SSR 含标题 + 「最后刷新」角标 + 「轮询 30s」",
      revPageHtml.includes("e2e 营收 BI 看板") && revPageHtml.includes("最后刷新") && revPageHtml.includes("轮询 30s"),
      `htmlLen=${revPageHtmlRaw.length} 命中title=${revPageHtml.includes("e2e 营收 BI 看板")}/最后刷新=${revPageHtml.includes("最后刷新")}/轮询30s=${revPageHtml.includes("轮询 30s")}`,
    );
    check("营收收藏页 SSR 含 REST 基址 + 「工具 list_revenue」路由徽标", revPageHtml.includes(`REST ${BACKEND_BASE}`) && revPageHtml.includes("工具 list_revenue"));
    check(
      "营收收藏页 SSR 实际渲染多图表组件树（趋势/业务线对比/地区占比卡片标题可见）",
      revPageHtml.includes("月度营收趋势") && revPageHtml.includes("业务线对比") && revPageHtml.includes("地区占比"),
      `命中 趋势=${revPageHtml.includes("月度营收趋势")}/业务线=${revPageHtml.includes("业务线对比")}/地区=${revPageHtml.includes("地区占比")}`,
    );

    // ══ G. 模拟数据自动识别（契约自动发现 + inventory 全链路）════════════════
    section("G. 模拟数据自动识别（/api/scenarios 发现 + inventory 生成/固化/取数/热更新）");

    // G1 发现接口：三场景齐备 + inventory 元信息与契约一致
    const scen = await fetchJson(`${frontendBase}/api/scenarios`);
    check("GET /api/scenarios 200 且返回场景数组", scen.status === 200 && Array.isArray(scen.body?.scenarios), `status=${scen.status}`);
    const scenIds = (scen.body?.scenarios ?? []).map((s) => s.id);
    check(
      "/api/scenarios 发现三场景（tickets/revenue/inventory）",
      ["tickets", "revenue", "inventory"].every((id) => scenIds.includes(id)),
      scenIds.join(","),
    );
    const invInfo = scen.body?.scenarios?.find((s) => s.id === "inventory");
    check(
      "inventory 场景信息一致（tool list_inventory · builtIn · 轮询 30s · 契约 v1 + projectionHash 同源）",
      invInfo?.tool === "list_inventory" &&
        invInfo?.builtIn === true &&
        invInfo?.refreshInterval === 30 &&
        invInfo?.contractVersion === 1 &&
        invInfo?.projectionHash === myInventoryHash,
      JSON.stringify(invInfo).slice(0, 160),
    );
    snippets.scenariosList = (scen.body?.scenarios ?? []).map((s) => `${s.id}(${s.tool}${s.builtIn ? ",内置" : ",人工"})`).join(" | ");
    snippets.inventoryHash = invInfo?.projectionHash ?? "(未解析)";

    // G2 场景切换器 SSR 含三场景入口（首页 server component 实时扫描注入）
    const gHome = await fetch(`${frontendBase}/`, { signal: AbortSignal.timeout(120_000) });
    const gHomeHtml = await gHome.text();
    check(
      "首页 SSR 场景切换器含三场景入口（工单看板 / 企业营收 BI / 库存看板）",
      gHomeHtml.includes("工单看板") && gHomeHtml.includes("企业营收 BI") && gHomeHtml.includes("库存看板"),
    );

    // G3 未知场景 → 400（scenario 参数按发现列表校验，不静默回落）
    const unknownChat = await fetch(`${frontendBase}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scenario: "no_such_scenario", messages: [{ role: "user", content: "x" }] }),
      signal: AbortSignal.timeout(60_000),
    });
    check("POST /api/chat 未知场景 → 400（按发现列表校验）", unknownChat.status === 400, `status=${unknownChat.status}`);

    // G4 inventory 生成（同一契约管线 + generateGenericDashboard 通用看板合成）
    const invChat = await postChat(frontendBase, "生成库存看板：展示库存明细", "inventory");
    check("POST /api/chat（scenario=inventory）200（text/event-stream）", invChat.ok);
    const invSummary = invChat.segments["pipeline-summary"] ?? "";
    const invReport = invChat.toolResults[0] ?? "";
    const invFullDsl = invChat.segments["generated-dsl"] ?? "";
    snippets.inventoryChatReport = invReport;
    snippets.inventoryFullDsl = invFullDsl;

    check(
      "inventory SSE 含 RUN_FINISHED 且无 RUN_ERROR",
      invChat.events.some((e) => e.type === "RUN_FINISHED") && !invChat.events.some((e) => e.type === "RUN_ERROR"),
    );
    check(
      "inventory summary 报告越权数据层剥离 2 条（$warehouse、datainventory）",
      invSummary.includes("剥离 2 条越权数据层"),
      invSummary.replace(/\n/g, " · "),
    );
    check("inventory summary 校验通过（1 轮）", invSummary.includes("校验通过（1 轮）"), invSummary.replace(/\n/g, " · "));
    check("inventory fullDsl 已产出且 root 为首行", invFullDsl.startsWith("root = "), invFullDsl.split("\n")[0]);
    check(
      "inventory fullDsl 注入契约数据层模板（$warehouse + Query + 30s 轮询）",
      invFullDsl.includes('$warehouse = "all"') &&
        invFullDsl.includes(
          `datainventory = Query("list_inventory", {warehouse: $warehouse}, {"rows":[],"totalSkus":0,"lowStock":0}, 30)`,
        ),
    );
    check(
      "inventory 仅白名单字段：fullDsl 不含 y 侧字段名（sku_id/item_name/stock_qty/warehouse_loc/updated_at）",
      !invFullDsl.includes("sku_id") &&
        !invFullDsl.includes("item_name") &&
        !invFullDsl.includes("stock_qty") &&
        !invFullDsl.includes("warehouse_loc") &&
        !invFullDsl.includes("updated_at"),
    );
    check(
      "inventory 通用看板组件齐备（Table+Col / LineChart+Series / KPI 卡 / Select+FormControl / Button+@Run / @Sum）",
      invFullDsl.includes("Table([") &&
        invFullDsl.includes("Col(") &&
        invFullDsl.includes("LineChart(") &&
        invFullDsl.includes("Series(") &&
        invFullDsl.includes("CardHeader(") &&
        invFullDsl.includes('Select("warehouse"') &&
        invFullDsl.includes("FormControl(") &&
        invFullDsl.includes("Action([@Run(datainventory)])") &&
        invFullDsl.includes("@Sum(datainventory.rows.stock)") &&
        invFullDsl.includes("datainventory.totalSkus"),
    );
    const inv = validateLang(invFullDsl, inventoryCompiled.rules);
    check("lang-core validateLang(inventory fullDsl) 通过（仅白名单字段，0 违规）", inv.ok, inv.errs.join("; "));

    // G5 inventory 固化（正确指纹 → 201）
    const invPub = await fetch(`${frontendBase}/api/publish`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        dsl: invFullDsl,
        title: "e2e 库存看板",
        contractVersion: inventoryContract.contractVersion,
        projectionHash: myInventoryHash,
      }),
    });
    check("POST /api/publish（inventory DSL + inventory 指纹）→ 201", invPub.status === 201, `status=${invPub.status}`);
    invRecord = await invPub.json();
    snippets.inventoryPublishRecord = JSON.stringify(invRecord);
    check("inventory 持久化 DSL 文本与提交值逐字一致", invRecord.dsl === invFullDsl);

    // G6 适配器命中通用 mock 端点（真实数据经计数代理）
    const compiledInventoryBackend = compileContract(inventoryContract, {
      fetch: (url, init) => fetch(`${PROXY_BASE}${url}`, init),
    });
    const iv1 = await compiledInventoryBackend.adapter({ warehouse: "all" });
    check(
      "inventory 适配器返回投影形状 {rows,totalSkus,lowStock}",
      Object.keys(iv1).sort().join(",") === "lowStock,rows,totalSkus",
      Object.keys(iv1).join(","),
    );
    check(
      "inventory rows 来自 mock JSON（14 行且 x 侧字段 sku/name/stock/warehouse/day）",
      Array.isArray(iv1.rows) && iv1.rows.length === 14 && iv1.rows.every((r) => Object.keys(r).sort().join(",") === "day,name,sku,stock,warehouse"),
      `rows=${iv1.rows?.length}`,
    );
    check(
      "inventory 标量与 mock JSON 一致（totalSkus=14 且 lowStock 为整数）",
      iv1.totalSkus === 14 && Number.isInteger(iv1.lowStock),
      `totalSkus=${iv1.totalSkus} lowStock=${iv1.lowStock}`,
    );
    check(
      "inventory 适配器真实命中 /api/v1/mock/list_inventory（代理观测）",
      proxyRequests.includes("/api/v1/mock/list_inventory?warehouse=all"),
      proxyRequests.join(" | "),
    );
    snippets.inventoryAdapterFirst = JSON.stringify(iv1).slice(0, 300);

    // G7 热更新：修改 mock JSON 文件 → 下一取数反映变化（mtime 缓存重读，无需重启）
    const mockJsonPath = path.join(HERE, "backend", "mock-data", "list_inventory.json");
    const mockOriginal = fs.readFileSync(mockJsonPath, "utf8");
    try {
      const parsed = JSON.parse(mockOriginal);
      const before = parsed.items[0].stock_qty;
      parsed.items[0].stock_qty = before + 123;
      parsed.meta.low_stock = 99;
      fs.writeFileSync(mockJsonPath, JSON.stringify(parsed, null, 2) + "\n", "utf8");
      const t = new Date();
      fs.utimesSync(mockJsonPath, t, new Date(t.getTime() + 6000)); // 显式推进 mtime，越过服务端 mtime 缓存
      const iv2 = await compiledInventoryBackend.adapter({ warehouse: "all" });
      check(
        "mock JSON 修改后下一取数反映变化（首行 stock +123 且 lowStock=99，无需重启）",
        iv2.rows[0].stock === before + 123 && iv2.lowStock === 99,
        `stock=${iv2.rows[0]?.stock} lowStock=${iv2.lowStock}`,
      );
      snippets.inventoryAdapterHot = `mock 文件热更新：首行 stock ${before} → ${iv2.rows[0]?.stock}；lowStock → ${iv2.lowStock}`;
    } finally {
      fs.writeFileSync(mockJsonPath, mockOriginal, "utf8"); // 原样恢复
    }

    // G8 inventory 收藏页 SSR（工具徽标路由 + 通用看板静态壳可见）
    const invPageRes = await fetch(`${frontendBase}/published/${invRecord.id}`, { signal: AbortSignal.timeout(120_000) });
    const invPageHtmlRaw = await invPageRes.text();
    const invPageHtml = invPageHtmlRaw.replace(/<!--(?:\s*|\$|\/\$|\$\?|\/\$\?)-->/g, "");
    snippets.inventoryPublishedPageHead = invPageHtmlRaw.replace(/\s+/g, " ").slice(0, 800);
    check("GET /published/[inventory id] 200", invPageRes.status === 200);
    check(
      "inventory 收藏页 SSR 含「工具 list_inventory」路由徽标 +「轮询 30s」+ 标题",
      invPageHtml.includes("工具 list_inventory") && invPageHtml.includes("轮询 30s") && invPageHtml.includes("e2e 库存看板"),
    );
    check(
      "inventory 收藏页 SSR 实际渲染通用看板组件树（KPI 卡标题 + 明细卡片标题可见）",
      invPageHtml.includes("totalSkus") && invPageHtml.includes("库存看板 明细"),
    );

    closeProxy();

    // ══ F. 全新启动冒烟（README 标准命令）════════════════════════════════
    section("F. 全新启动冒烟（冷启动 + 健康检查 + 干净关闭）");
    await stopAll();
    check(
      `主链路进程已全部退出（${FRONTEND_PORT}/${BACKEND_PORT}/${PROXY_PORT} 释放）`,
      !((await tcpOpen(FRONTEND_PORT)) || (await tcpOpen(BACKEND_PORT)) || (await tcpOpen(PROXY_PORT))),
    );
    fs.rmSync(dataDir, { recursive: true, force: true }); // 无残留状态：收藏库从零
    fs.rmSync(path.join(FRONTEND_DIR, FRONTEND_DIST_DIR), { recursive: true, force: true }); // 无残留编译缓存（只清 e2e 自己的 distDir，不动 .next）

    const build2 = run("pnpm", ["--filter", "@openuidev/lang-core", "run", "build"]);
    check("[README 步骤1] lang-core build 退出码 0", build2.code === 0);
    startNode([BACKEND_SCRIPT], { env: { PORT: String(BACKEND_PORT) }, logName: "backend-smoke.log" }); // README 标准命令（默认 TICK_MS=5000；端口随 env 覆盖）
    {
      const t0 = Date.now();
      while (!(await tcpOpen(BACKEND_PORT))) {
        if (Date.now() - t0 > 20_000) check(`[README 步骤2] backend 冷启动监听 ${BACKEND_PORT}`, false);
        await sleep(300);
      }
      check(`[README 步骤2] node demo/backend/server.mjs 冷启动监听 ${BACKEND_PORT}`, true);
    }
    const inst = run("pnpm", ["--dir", "demo/frontend", "install"]);
    check("[README 步骤3a] pnpm --dir demo/frontend install 退出码 0", inst.code === 0, inst.out.trim().split("\n").slice(-1)[0] ?? "");
    startShell("pnpm", ["--dir", "demo/frontend", "dev"], { env: { PORT: String(FRONTEND_PORT), NEXT_DIST_DIR: FRONTEND_DIST_DIR }, logName: "frontend-smoke.log" });
    const smokeBase = await (async () => {
      const t0 = Date.now();
      for (;;) {
        for (const base of [`http://127.0.0.1:${FRONTEND_PORT}`, `http://localhost:${FRONTEND_PORT}`]) {
          const r = await fetchJson(`${base}/api/published`, { timeoutMs: 8000 }).catch(() => null);
          if (r && r.status === 200 && r.body && Array.isArray(r.body.items)) return base;
        }
        if (Date.now() - t0 > 420_000) check("[README 步骤3b] 前端 dev 冷启动就绪", false, "420s 未就绪，见 e2e-logs/frontend-smoke.log");
        await sleep(3000);
      }
    })();
    check("[README 步骤3b] pnpm --dir demo/frontend dev 冷启动就绪（全量重编译）", true, smokeBase);
    const smokeStore = await fetchJson(`${smokeBase}/api/published`);
    check("冷启动零状态：收藏库为空（无残留状态依赖）", smokeStore.status === 200 && smokeStore.body.items.length === 0, `items=${smokeStore.body.items?.length ?? "n/a"}`);
    const smokeHome = await fetch(`${smokeBase}/`, { signal: AbortSignal.timeout(180_000) });
    check("前端健康检查：GET / 200", smokeHome.status === 200);
    const smokeBackend = await fetchJson(`${BACKEND_BASE}/api/v1/tickets?days=7&status=open`);
    check("后端健康检查：GET /api/v1/tickets 200 且形状合法", smokeBackend.status === 200 && smokeBackend.body.meta.total === smokeBackend.body.list.length);
    const smokeBackendRevenue = await fetchJson(`${BACKEND_BASE}/api/v1/revenue?months=6&segment=all`);
    check(
      "后端健康检查：GET /api/v1/revenue 200 且形状合法（双场景端点共存）",
      smokeBackendRevenue.status === 200 && smokeBackendRevenue.body.meta.total_rows === smokeBackendRevenue.body.records.length,
    );
    const smokeBackendRoot = await fetchJson(`${BACKEND_BASE}/`);
    check("后端健康检查：GET / 服务自描述 200", smokeBackendRoot.status === 200 && smokeBackendRoot.body?.service === "ticket-system-demo");

    await stopAll();
    check(
      `冒烟后干净关闭（${FRONTEND_PORT}/${BACKEND_PORT} 端口释放，无残留进程）`,
      !((await tcpOpen(FRONTEND_PORT)) || (await tcpOpen(BACKEND_PORT))),
    );
    fs.rmSync(path.join(FRONTEND_DIR, FRONTEND_DIST_DIR), { recursive: true, force: true }); // 清理 e2e 自己的编译缓存
    check("无残留状态：.data 不存在（e2e 临时数据已清理）", !fs.existsSync(dataDir));
    check(`无残留编译缓存：${FRONTEND_DIST_DIR} 不存在（默认 .next 未被触碰）`, !fs.existsSync(path.join(FRONTEND_DIR, FRONTEND_DIST_DIR)));
  } finally {
    await stopAll().catch(() => {});
    // 恢复 .data 备份 + 清理 e2e 自己的编译缓存（中止路径也不留残留）
    fs.rmSync(path.join(FRONTEND_DIR, FRONTEND_DIST_DIR), { recursive: true, force: true });
    fs.rmSync(dataDir, { recursive: true, force: true });
    if (hadData && fs.existsSync(dataBak)) fs.renameSync(dataBak, dataDir);
  }

  // ══ 报告（追加新章节，不重写既有内容）═════════════════════════════════════
  appendReport(startedAt, {
    myHash,
    myRevenueHash,
    myInventoryHash,
    reportedHash: reportedHashSafe(),
    reportedRevenueHash: reportedRevenueHashSafe(),
    inventoryHash: snippets.inventoryHash ?? "(未解析)",
    record,
    revRecord,
    inventoryRecord: invRecord,
  });
  const failed = results.filter((r) => !r.ok);
  console.log(`\n[e2e] 结果：${results.length - failed.length}/${results.length} 断言通过；报告 → ${path.relative(REPO, REPORT_FILE)}`);
  process.exit(failed.length === 0 ? 0 : 1);

  function reportedHashSafe() {
    return (/projectionHash ([0-9a-f]+)/.exec(snippets.chatReport ?? "")?.[1] ?? "(未解析)");
  }

  function reportedRevenueHashSafe() {
    return (/projectionHash ([0-9a-f]+)/.exec(snippets.revenueChatReport ?? "")?.[1] ?? "(未解析)");
  }
}

/**
 * 追加一轮验证报告到 demo/e2e-report.md（不重写既有内容）。
 * 每轮一个新章节：标题含轮次序号；含双场景命令、断言结果、关键片段、
 * 指纹一致性与营收场景人工验证清单。
 */
function appendReport(startedAt, info) {
  const passed = results.filter((r) => r.ok).length;
  const esc = (s) => String(s ?? "").replace(/`/g, "\\`");
  const failedCount = results.length - passed;
  let rounds = 0;
  try {
    rounds = fs
      .readFileSync(REPORT_FILE, "utf8")
      .split(/^# /m)
      .filter((h) => h.startsWith("E2E 验证报告")).length;
  } catch {
    /* 报告文件尚不存在 → 轮次 1 */
  }

  const lines = [];
  lines.push(`# E2E 验证报告 —— 轮次 ${rounds + 1}：模拟数据自动识别扩展（契约自动发现 + inventory 示例场景）`);
  lines.push("");
  lines.push(`- 执行脚本：\`node demo/e2e.mjs\`（仓库根目录；零第三方依赖）`);
  lines.push(
    `- 执行时间：${startedAt.toLocaleString("zh-CN", { hour12: false })} · Node ${process.version} · ${process.platform}`,
  );
  lines.push(
    `- 端口（env 覆盖，不传即默认 3000/3999/3998）：前台 ${FRONTEND_PORT} / 后台 ${BACKEND_PORT} / 计数代理 ${PROXY_PORT}`,
  );
  lines.push(`- 验证对象：\`demo/backend\`（工单 + 营收双端点 + 通用 mock 端点）+ \`packages/lang-core\` 契约模块 + \`demo/frontend\`（契约自动发现多场景）`);
  lines.push(
    `- 本章覆盖：既有工单/营收场景断言全部保持通过；营收场景断言（生成仅白名单字段/autoFixed 修复、publish 固化、收藏页经适配器真实命中营收端点、两次取数数据变化）`,
  );
  lines.push(
    `- 本章新增（G 组）：模拟数据自动识别 —— /api/scenarios 契约自动发现 inventory、场景切换器三场景 SSR、未知场景 400、inventory 通用看板生成（仅白名单字段且 validateLang 过）、固化、适配器命中 /api/v1/mock/list_inventory 真实数据、修改 mock JSON 后下一取数反映变化（热更新）`,
  );
  lines.push(`- 结果：**${passed}/${results.length} 断言通过**${failedCount === 0 ? "" : `（${failedCount} 项失败）`}`);
  lines.push("");
  lines.push(`## 执行的命令（本轮实际端口）`);
  lines.push("");
  lines.push("```bash");
  lines.push(`pnpm --filter @openuidev/lang-core run build        # A/冒烟：构建源码版契约模块`);
  lines.push(`node demo/backend/server.mjs                       # B/冒烟：外部业务 REST（主链路 TICK_MS=800 加速）`);
  lines.push(`pnpm --dir demo/frontend dev                       # C/冒烟：前台（主链路 MOCK_LLM=1 PORT=${FRONTEND_PORT} TICKET_BACKEND=${BACKEND_BASE}）`);
  lines.push(`curl -X POST http://localhost:${FRONTEND_PORT}/api/chat -H 'Content-Type: application/json' \\`);
  lines.push(`  -d '{"messages":[{"role":"user","content":"做一个工单看板：…"}]}'`);
  lines.push(`  # 营收场景：-d '{"scenario":"revenue","messages":[{"role":"user","content":"做一个企业营收 BI 大屏：…"}]}'`);
  lines.push(`curl -X POST http://localhost:${FRONTEND_PORT}/api/publish ...  # D/D2：固化（dsl + contractVersion=3 + 各场景 projectionHash）`);
  lines.push(`curl http://localhost:${FRONTEND_PORT}/api/published          # D/D2：收藏列表（含两场景记录）`);
  lines.push(`curl http://localhost:${FRONTEND_PORT}/api/scenarios         # G：契约自动发现（tickets/revenue/inventory…）`);
  lines.push(`# E/E2：契约适配器（compileContract + 注入 fetch）经计数代理（127.0.0.1:${PROXY_PORT}）命中 demo/backend`);
  lines.push(`curl 'http://127.0.0.1:${BACKEND_PORT}/api/v1/tickets?days=7&status=open'   # 工单后端直查对照`);
  lines.push(`curl 'http://127.0.0.1:${BACKEND_PORT}/api/v1/revenue?months=12&segment=all'  # 营收后端直查对照`);
  lines.push(`curl 'http://127.0.0.1:${BACKEND_PORT}/api/v1/mock/list_inventory'  # G：通用 mock 端点（读 mock-data/list_inventory.json）`);
  lines.push("```");
  lines.push("");
  lines.push(`## 断言结果（${passed}/${results.length}）`);
  lines.push("");
  let lastSection = "";
  for (const r of results) {
    if (r.section !== lastSection) {
      lines.push(`### ${r.section}`);
      lastSection = r.section;
    }
    lines.push(`- [${r.ok ? "PASS" : "FAIL"}] ${r.name}${r.note ? ` — ${r.note}` : ""}`);
  }
  lines.push("");
  lines.push(`## 关键输出片段`);
  lines.push("");
  lines.push(`### 工单场景 /api/chat 契约管线报告（节选）`);
  lines.push("");
  lines.push("```text");
  lines.push(esc(snippets.chatReport ?? "(缺失)"));
  lines.push("```");
  lines.push("");
  lines.push(`### 营收场景 /api/chat 契约管线报告（节选）`);
  lines.push("");
  lines.push("```text");
  lines.push(esc(snippets.revenueChatReport ?? "(缺失)"));
  lines.push("```");
  lines.push("");
  lines.push(`### 营收 fullDsl（修复后 + 注入数据层，节选）`);
  lines.push("");
  lines.push("```text");
  lines.push(esc((snippets.revenueFullDsl ?? "").split("\n").slice(0, 18).join("\n")));
  lines.push("```");
  lines.push("");
  lines.push(`### 固化记录（两场景）`);
  lines.push("");
  lines.push("```json");
  lines.push(`# 工单: ${esc(snippets.publishRecord ?? "(缺失)")}`);
  lines.push(`# 营收: ${esc(snippets.revenuePublishRecord ?? "(缺失)")}`);
  lines.push("```");
  lines.push("");
  lines.push(`### 模拟数据自动识别（G 组）发现结果与 inventory 生成`);
  lines.push("");
  lines.push("```text");
  lines.push(`# /api/scenarios 发现: ${esc(snippets.scenariosList ?? "(缺失)")}`);
  lines.push(`# inventory 契约管线报告:`);
  lines.push(esc(snippets.inventoryChatReport ?? "(缺失)"));
  lines.push(`# inventory fullDsl（通用看板合成，节选前 14 行）:`);
  lines.push(esc((snippets.inventoryFullDsl ?? "").split("\n").slice(0, 14).join("\n")));
  lines.push("```");
  lines.push("");
  lines.push(`### 固化记录（inventory，G 组）`);
  lines.push("");
  lines.push("```json");
  lines.push(`# 库存: ${esc(snippets.inventoryPublishRecord ?? "(缺失)")}`);
  lines.push("```");
  lines.push("");
  lines.push(`### 适配器两次取数（经计数代理，投影后 x 侧形状）`);
  lines.push("");
  lines.push("```text");
  lines.push(`# 工单第一次: ${esc(snippets.adapterFirst ?? "")}`);
  lines.push(`# 工单 3.5s 后: ${esc(snippets.adapterSecond ?? "")}`);
  lines.push(`# 营收第一次: ${esc(snippets.revenueAdapterFirst ?? "")}`);
  lines.push(`# 营收 3.5s 后: ${esc(snippets.revenueAdapterSecond ?? "")}`);
  lines.push(`# 库存第一次（mock JSON 静态数据）: ${esc(snippets.inventoryAdapterFirst ?? "")}`);
  lines.push(`# 库存 mock 热更新后: ${esc(snippets.inventoryAdapterHot ?? "")}`);
  lines.push(`# 代理观测请求: ${esc(snippets.proxyRequests ?? "")}`);
  lines.push(`# 工单后端时变: ${esc(snippets.backendTimeVary ?? "")}`);
  lines.push(`# 营收后端时变: ${esc(snippets.revenueTimeVary ?? "")}`);
  lines.push("```");
  lines.push("");
  lines.push(`### 指纹一致性（三契约各自计算）`);
  lines.push("");
  lines.push(`- 工单：脚本独立计算 projectionHash = \`${info.myHash}\`；/api/chat 报告 = \`${info.reportedHash}\`；/api/publish 持久化 = \`${info.record?.projectionHash ?? "(缺失)"}\``);
  lines.push(`- 营收：脚本独立计算 projectionHash = \`${info.myRevenueHash}\`；/api/chat 报告 = \`${info.reportedRevenueHash}\`；/api/publish 持久化 = \`${info.revRecord?.projectionHash ?? "(缺失)"}\``);
  lines.push(`- 库存：脚本独立计算 projectionHash = \`${info.myInventoryHash}\`；/api/scenarios = \`${info.inventoryHash ?? "(缺失)"}\`；/api/publish 持久化 = \`${info.inventoryRecord?.projectionHash ?? "(缺失)"}\``);
  lines.push("");
  lines.push(`## 营收场景人工验证清单（新增，按顺序操作）`);
  lines.push("");
  lines.push(`| # | 验收点 | 操作步骤 | 预期现象 |`);
  lines.push(`| --- | --- | --- | --- |`);
  lines.push(`| 1 | 场景入口 | 打开前台首页，看对话区顶部 | ThreadHeader 左侧有两个场景按钮「工单看板 / 企业营收 BI」，当前选中项高亮；starters 快捷指令随场景切换 |`);
  lines.push(`| 2 | 营收生成 | 切到「企业营收 BI」，点快捷指令「企业营收 BI」 | 时间线显示「剥离 3 条越权数据层 · autoFixed 修复 1 处（rev_amount -> revenue）」；对话内渲染多图表看板（趋势线/业务线柱状/地区饼图/KPI/明细表，方案 A 为 defaults 静态值） |`);
  lines.push(`| 3 | 草稿画布（方案 B） | 看右侧画布 | 画布以营收契约 fixture 静态渲染同一份 DSL（画布头显示 契约 v3 · 营收 projectionHash · list_revenue） |`);
  lines.push(`| 4 | 收藏固化 | 点「★ 收藏固化」 | 收藏列表出现营收条目；与工单条目并存（按 DSL 工具名各自过闸门） |`);
  lines.push(`| 5 | 营收大屏 | 打开营收收藏条目 /published/[id] | 徽标「● 最后刷新 hh:mm:ss」「轮询 30s」「REST 基址」「工具 list_revenue」「契约 v3 · 营收 hash」；表格为真实后端数据（月份/业务线/地区/营收/订单量五列） |`);
  lines.push(`| 6 | 30s 周期刷新 | 停留约 35~65 秒 | 「最后刷新」角标每 30 秒更新；当月行营收/订单量随后端每 5 秒新订单增长，地区占比饼图微移，ARPU 随重算变化 |`);
  lines.push(`| 7 | 筛选联动 | 在大屏切换「时间范围/业务线」下拉 | Query 参数随 $months/$segment 变化重查（行数变为 N 月 × 4 地区）；点「立即刷新」按钮立即重取（@Run 强制 invalidate） |`);
  lines.push("");
  lines.push(`## 模拟数据自动识别人工验证清单（G 组新增：人工补充场景 → 免改码免重启生效）`);
  lines.push("");
  lines.push(`| # | 验收点 | 操作步骤 | 预期现象 |`);
  lines.push(`| --- | --- | --- | --- |`);
  lines.push(`| 1 | 内置范本 | 打开前台首页 | 场景切换器含「工单看板 / 企业营收 BI / 库存看板」三个按钮；切到「库存看板」出现「生成库存看板」提问模板（通用场景自动生成） |`);
  lines.push(`| 2 | 库存生成 | 切到「库存看板」，点快捷指令「库存看板」 | 时间线显示「剥离 2 条越权数据层 · autoFixed 修复 0 处 · 校验通过（1 轮）」；对话内渲染通用看板（仓库筛选下拉 + KPI 卡 + 趋势图 + 明细表 + 立即刷新按钮） |`);
  lines.push(`| 3 | 固化与大屏 | 点「★ 收藏固化」→ 打开 /published/[id] | 徽标「工具 list_inventory」「轮询 30s」；表格为 mock-data/list_inventory.json 真实数据（sku/name/stock/warehouse/day 五列，14 行） |`);
  lines.push(`| 4 | mock 数据热更新 | 编辑 demo/backend/mock-data/list_inventory.json（如改某行 stock_qty），保存后等待 ≤30s | 下个轮询周期大屏即反映新值（mtime 缓存重读，无需重启任何进程） |`);
  lines.push(`| 5 | 人工补充新场景 | 复制 inventory 两文件改名（如 contracts/assets.contract.json + mock-data/list_assets.json，改 tool/字段），**刷新浏览器** | 场景切换器自动出现新场景按钮 + 提问模板；生成→固化→大屏轮询全链路可用（不改代码、不重启） |`);
  lines.push("");
  lines.push(
    `> 机制不变性备注：模拟数据自动识别复用同一条 契约扫描（validateContract）→ compileContract → 官方 generateSystemPrompt → 生成闭环 → 固化闸门 → 适配器轮询 管线；新增仅为契约文件 + mock 数据文件 + 通用看板合成器（generateGenericDashboard）。`,
  );
  lines.push("");
  lines.push(
    `> 机制不变性备注：营收场景与工单场景共用同一条 compileContract → 官方 generateSystemPrompt → 生成闭环 → 固化闸门 → 适配器轮询管线；新增仅为一份契约 JSON + 场景入口路由。`,
  );
  lines.push("");

  const existing = fs.existsSync(REPORT_FILE) ? fs.readFileSync(REPORT_FILE, "utf8") : "";
  const separator = existing.trim().length > 0 ? "\n---\n\n" : "";
  fs.writeFileSync(REPORT_FILE, `${existing}${separator}${lines.join("\n")}`, "utf8");
}


main().catch((err) => {
  console.error(`\n[e2e] 中止：${err?.message ?? err}`);
  if (err?.stack) console.error(err.stack.split("\n").slice(0, 4).join("\n"));
  const failedCount = results.filter((r) => !r.ok).length;
  console.error(`[e2e] 已通过 ${results.length - failedCount}/${results.length} 断言；报告见 e2e-report.md（失败项标注 FAIL）`);
  try {
    appendReport(new Date(), {
      myHash: "(中止，未计算)",
      myRevenueHash: "(中止，未计算)",
      myInventoryHash: "(中止，未计算)",
      reportedHash: "(未解析)",
      reportedRevenueHash: "(未解析)",
      inventoryHash: "(未解析)",
      record: null,
      revRecord: null,
      inventoryRecord: null,
    });
  } catch {
    /* 报告生成失败不掩盖原始错误 */
  }
  process.exit(1);
});
