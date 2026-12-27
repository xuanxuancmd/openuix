#!/usr/bin/env node
// demo/backend/test.mjs —— demo 后端自测（零依赖，仅 Node 内置模块，Node >= 20）。
//
// 验证内容（对应任务验收标准）：
//   [A] 响应形状严格符合契约：{"list":[{id,subject,created_at,amount,status}],"meta":{total}}
//   [B] days / status 过滤真实生效（含组合过滤、按 id 集合守恒、非法参数 400）
//   [C] 数据随时间演化：相邻两次请求可见差异（新增 / 估价核定金额变动 / 状态翻转）
//   [D] CORS 面向 localhost 前端直连（含 Authorization 头的预检）
//   [E] 营收端点（第二个示例场景）：{"records":[{stat_month,biz_line,region_name,rev_amount,
//       ord_cnt}],"meta":{total_rows,total_revenue,total_orders,arpu}} 严格形状 /
//       months+segment 过滤（网格完备可精确计数）/ 时变演化（新订单推高 + 地区占比微移）/ 400
//   [F] 通用 mock 端点（模拟数据自动识别体系）：GET /api/v1/mock/<tool> ——
//       读 json（静态对象原样返回，含仓库自带 inventory 样本）/ 读 mjs（导出函数
//       每次请求动态求值，参数透传）/ mtime 变更后重读（人工改 JSON 后下个轮询周期
//       生效）/ 未找到 404 / json 优先于 mjs
//
// 运行：node demo/backend/test.mjs（任意工作目录均可；自动随机端口，不占用默认 3999）
// 退出码：全部断言通过 → 0；任一失败 → 1。
//
// 策略：起两个服务实例，让每类断言都在确定性条件下运行 ——
//   冻结实例（TICK_MS=3600000）：验证形状 / 过滤 / 错误处理，排除演化对跨请求断言的干扰；
//   加速实例（TICK_MS=250）  ：专测时变性（演化规则的确定性见 server.mjs 注释）。

import { spawn } from "node:child_process";
import { promises as fsp } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SERVER = path.join(HERE, "server.mjs");
const DAY_MS = 86_400_000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let passed = 0;
let failed = 0;

function check(name, ok, detail = "") {
  if (ok) {
    passed += 1;
    console.log(`  ok   ${name}`);
  } else {
    failed += 1;
    console.error(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

// ---------------------------------------------------------------------------
// 启动 / 停止被测服务
// ---------------------------------------------------------------------------
function randPort() {
  return 20000 + Math.floor(Math.random() * 20000);
}

async function startServer(tickMs) {
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    const port = randPort();
    const child = spawn(process.execPath, [SERVER], {
      env: { ...process.env, PORT: String(port), TICK_MS: String(tickMs) },
      stdio: ["ignore", "inherit", "inherit"],
    });
    const base = `http://127.0.0.1:${port}`;
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      if (child.exitCode !== null || child.signalCode !== null) break; // 进程已退出，换端口重试
      try {
        const res = await fetch(`${base}/api/v1/tickets?days=365`);
        if (res.ok) return { child, base };
      } catch {
        /* 服务尚未就绪，稍后重试 */
      }
      await sleep(100);
    }
    child.kill();
  }
  throw new Error("无法在随机端口启动 server.mjs（重试 5 次失败）");
}

function stopServer(child) {
  return new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) return resolve();
    const force = setTimeout(() => {
      child.kill("SIGKILL");
      resolve();
    }, 2000);
    child.once("exit", () => {
      clearTimeout(force);
      resolve();
    });
    child.kill();
  });
}

// ---------------------------------------------------------------------------
// 通用断言：契约形状（每次请求都全量校验）
// ---------------------------------------------------------------------------
const ENVELOPE_KEYS = "list,meta";
const ITEM_KEYS = "amount,created_at,id,status,subject";

async function getTickets(base, query = "") {
  const res = await fetch(`${base}/api/v1/tickets${query}`);
  let body = null;
  try {
    body = await res.json();
  } catch (err) {
    body = { parseError: String(err) };
  }
  return { res, body };
}

function validateEnvelope(tag, { res, body }) {
  const ct = res.headers.get("content-type") || "";
  check(
    `${tag}: HTTP 200 且 content-type=application/json`,
    res.status === 200 && ct.startsWith("application/json"),
    `status=${res.status} content-type=${ct}`
  );

  check(
    `${tag}: 顶层键严格为 {list, meta}`,
    !!body && typeof body === "object" && Object.keys(body).sort().join(",") === ENVELOPE_KEYS,
    `实际键=${body ? Object.keys(body).join(",") : body}`
  );

  const listOk = Array.isArray(body?.list);
  check(`${tag}: list 是数组`, listOk, `实际类型=${Array.isArray(body?.list) ? "array" : typeof body?.list}`);

  const metaOk =
    !!body?.meta &&
    typeof body.meta === "object" &&
    Object.keys(body.meta).join(",") === "total" &&
    typeof body.meta.total === "number" &&
    Number.isInteger(body.meta.total);
  check(`${tag}: meta 严格为 {total:整数}`, metaOk, `实际 meta=${JSON.stringify(body?.meta)}`);

  check(
    `${tag}: meta.total === list.length（过滤后条数）`,
    metaOk && listOk && body.meta.total === body.list.length,
    `total=${body?.meta?.total} len=${body?.list?.length}`
  );

  if (listOk) {
    const bad = body.list.find(
      (t) =>
        Object.keys(t).sort().join(",") !== ITEM_KEYS ||
        typeof t.id !== "string" ||
        t.id === "" ||
        typeof t.subject !== "string" ||
        t.subject === "" ||
        typeof t.created_at !== "string" ||
        Number.isNaN(Date.parse(t.created_at)) ||
        typeof t.amount !== "number" ||
        !Number.isFinite(t.amount) ||
        t.amount < 0 ||
        (t.status !== "open" && t.status !== "closed")
    );
    check(
      `${tag}: 每条工单严格为 {id,subject,created_at,amount,status} 且类型合法（ISO8601/snake_case 保留）`,
      bad === undefined,
      `违规样例=${JSON.stringify(bad)}`
    );

    let sortedDesc = true;
    for (let i = 1; i < body.list.length; i += 1) {
      if (Date.parse(body.list[i - 1].created_at) < Date.parse(body.list[i].created_at)) {
        sortedDesc = false;
        break;
      }
    }
    check(`${tag}: list 按 created_at 倒序（最新在前）`, sortedDesc);
  }

  check(
    `${tag}: CORS Access-Control-Allow-Origin 已放行`,
    res.headers.get("access-control-allow-origin") === "*",
    `实际=${res.headers.get("access-control-allow-origin")}`
  );
}

function idsOf(list) {
  return new Set(list.map((t) => t.id));
}

// ---------------------------------------------------------------------------
// [冻结实例] 形状 / 过滤 / 错误处理 / CORS
// ---------------------------------------------------------------------------
async function assertShapeAndFilters(base) {
  console.log("\n== [冻结实例] 形状 / 过滤 / 错误处理 / CORS ==");

  const all = await getTickets(base);
  validateEnvelope("无过滤", all);
  check(
    "无过滤: seed 生效，list ≥ 20 条",
    Array.isArray(all.body?.list) && all.body.list.length >= 20,
    `len=${all.body?.list?.length}`
  );
  const totalAll = all.body.meta.total;
  const idsAll = idsOf(all.body.list);

  // --- status 过滤 ---
  const open = await getTickets(base, "?status=open");
  validateEnvelope("status=open", open);
  check("status=open: 每条 status 均为 open", open.body.list.every((t) => t.status === "open"));
  check(
    "status=open: 结果非空且少于全量（过滤真实生效）",
    open.body.meta.total > 0 && open.body.meta.total < totalAll,
    `open=${open.body.meta.total} all=${totalAll}`
  );

  const closed = await getTickets(base, "?status=closed");
  validateEnvelope("status=closed", closed);
  check("status=closed: 每条 status 均为 closed", closed.body.list.every((t) => t.status === "closed"));

  check(
    "status 过滤: open+closed 恰等于全量（无遗漏、无重叠）",
    open.body.meta.total + closed.body.meta.total === totalAll,
    `${open.body.meta.total}+${closed.body.meta.total} != ${totalAll}`
  );

  // --- days 过滤 ---
  const before = Date.now();
  const d1 = await getTickets(base, "?days=1");
  validateEnvelope("days=1", d1);
  check(
    "days=1: 每条 created_at 都在 1 天窗口内",
    d1.body.list.every((t) => Date.parse(t.created_at) >= before - DAY_MS - 2000)
  );
  check(
    "days=1: 仅保留最近 1 天的工单（seed 恰好只有 1 条）",
    d1.body.meta.total === 1,
    `实际 total=${d1.body.meta.total}`
  );

  const d7 = await getTickets(base, "?days=7");
  validateEnvelope("days=7", d7);
  check(
    "days=7: 每条 created_at 都在 7 天窗口内",
    d7.body.list.every((t) => Date.parse(t.created_at) >= before - 7 * DAY_MS - 2000)
  );
  check(
    "days=7: 过滤真实生效（1 < 7 < 全量）",
    d1.body.meta.total < d7.body.meta.total && d7.body.meta.total < totalAll,
    `1天=${d1.body.meta.total} 7天=${d7.body.meta.total} 全量=${totalAll}`
  );
  check(
    "days=7: 至少剔除了 15 条更老的工单",
    totalAll - d7.body.meta.total >= 15,
    `剔除=${totalAll - d7.body.meta.total}`
  );
  check(
    "days=7 ⊇ days=1（嵌套一致）",
    [...idsOf(d1.body.list)].every((id) => idsOf(d7.body.list).has(id))
  );

  const d30 = await getTickets(base, "?days=30");
  validateEnvelope("days=30", d30);
  check(
    "days=30: 每条 created_at 都在 30 天窗口内",
    d30.body.list.every((t) => Date.parse(t.created_at) >= before - 30 * DAY_MS - 2000)
  );
  check(
    "days=30 ⊇ days=7（嵌套一致）",
    [...idsOf(d7.body.list)].every((id) => idsOf(d30.body.list).has(id))
  );

  // --- 组合过滤 ---
  const d7open = await getTickets(base, "?days=7&status=open");
  validateEnvelope("days=7&status=open", d7open);
  check(
    "组合过滤: 每条都 open 且在 7 天内",
    d7open.body.list.every(
      (t) => t.status === "open" && Date.parse(t.created_at) >= before - 7 * DAY_MS - 2000
    )
  );
  const expectIds = [...idsOf(d7.body.list)].filter((id) => idsAll.has(id) && idsOf(open.body.list).has(id));
  const gotIds = [...idsOf(d7open.body.list)];
  check(
    "组合过滤: 恰等于 days=7 ∩ status=open（按 id 集合）",
    d7open.body.meta.total === expectIds.length &&
      gotIds.every((id) => expectIds.includes(id)) &&
      expectIds.every((id) => idsOf(d7open.body.list).has(id)),
    `组合=${d7open.body.meta.total} 交集=${expectIds.length}`
  );

  // --- 参数校验（400）---
  for (const bad of ["days=0", "days=-5", "days=abc", "days=1.5", "days=366", "status=OPEN", "status=paused"]) {
    const res = await fetch(`${base}/api/v1/tickets?${bad}`);
    const body = await res.json().catch(() => null);
    check(
      `非法参数 ${bad} → 400 + error.code=invalid_parameter`,
      res.status === 400 && body?.error?.code === "invalid_parameter",
      `status=${res.status} body=${JSON.stringify(body)}`
    );
  }

  // --- 宽容行为 ---
  const empty = await fetch(`${base}/api/v1/tickets?days=&status=`);
  check("空参数 days=&status= 视为缺省 → 200", empty.status === 200, `status=${empty.status}`);

  const extra = await fetch(`${base}/api/v1/tickets?foo=bar&days=7`);
  check("未知参数被忽略 → 200", extra.status === 200, `status=${extra.status}`);

  // --- 路由 / 方法 / 预检 ---
  const nf = await fetch(`${base}/api/v1/nope`);
  const nfBody = await nf.json().catch(() => null);
  check(
    "未知路由 → 404 JSON",
    nf.status === 404 && nfBody?.error?.code === "not_found",
    `status=${nf.status}`
  );

  const mna = await fetch(`${base}/api/v1/tickets`, { method: "POST" });
  check("POST /api/v1/tickets → 405", mna.status === 405, `status=${mna.status}`);

  const pre = await fetch(`${base}/api/v1/tickets`, { method: "OPTIONS" });
  check(
    "OPTIONS 预检 → 204 + CORS 头（含 Authorization，设计方案适配器可带 Bearer）",
    pre.status === 204 &&
      pre.headers.get("access-control-allow-origin") === "*" &&
      (pre.headers.get("access-control-allow-headers") || "").includes("Authorization"),
    `status=${pre.status} allowHeaders=${pre.headers.get("access-control-allow-headers")}`
  );

  const root = await fetch(`${base}/`);
  const rootBody = await root.json().catch(() => null);
  check(
    "GET / 服务自描述 → 200 JSON",
    root.status === 200 && rootBody?.service === "ticket-system-demo",
    `status=${root.status}`
  );
}

// ---------------------------------------------------------------------------
// [加速实例] 时变性：相邻两次请求可见差异
// ---------------------------------------------------------------------------
async function assertTimeVariance(base) {
  console.log("\n== [加速实例] 时变性：相邻两次请求可见差异（TICK_MS=250）==");

  const a = await getTickets(base);
  validateEnvelope("快照A", a);
  const idsA = idsOf(a.body.list);
  const newestA = a.body.list[0]; // list 倒序 → 最新在前
  const openA = a.body.list.filter((t) => t.status === "open");
  const oldestOpenA = openA[openA.length - 1];
  const d1a = await getTickets(base, "?days=1");

  await sleep(1100); // 至少 3~4 个 tick

  const b = await getTickets(base);
  validateEnvelope("快照B", b);
  const d1b = await getTickets(base, "?days=1");

  check(
    "时变性: 新增工单使 total 增长",
    b.body.meta.total > a.body.meta.total,
    `A=${a.body.meta.total} B=${b.body.meta.total}`
  );
  const newIds = [...idsOf(b.body.list)].filter((id) => !idsA.has(id));
  check(
    "时变性: 出现 A 中不存在的新工单 id",
    newIds.length >= 3,
    `新增 ${newIds.length} 条: ${newIds.slice(0, 5).join(", ")}`
  );
  check(
    "时变性: 两次响应内容不同（30s 轮询刷新必然可见变化）",
    JSON.stringify(a.body.list) !== JSON.stringify(b.body.list)
  );

  const newestB = b.body.list.find((t) => t.id === newestA.id);
  check(
    "时变性: A 中最新工单经「估价核定」后 amount 改变",
    !!newestB && newestB.amount !== newestA.amount,
    `A=${newestA.amount} B=${newestB?.amount}`
  );

  const oldestOpenB = b.body.list.find((t) => t.id === oldestOpenA.id);
  check(
    "时变性: A 中最老的 open 工单已被关闭（status 翻转）",
    !!oldestOpenB && oldestOpenB.status === "closed",
    `A=${oldestOpenA.status} B=${oldestOpenB?.status}`
  );

  check(
    "时变性: days=1 视图随新工单增长（收藏页轮询看到同样的变化）",
    d1b.body.meta.total > d1a.body.meta.total,
    `A=${d1a.body.meta.total} B=${d1b.body.meta.total}`
  );
}

// ---------------------------------------------------------------------------
// [营收端点] 形状 / 过滤 / 错误处理（冻结实例）
// ---------------------------------------------------------------------------
const REV_ITEM_KEYS = "biz_line,ord_cnt,region_name,rev_amount,stat_month";
const REV_META_KEYS = "arpu,total_orders,total_revenue,total_rows";
const REV_BIZ_LINES = ["cloud", "hardware", "saas", "service"];
const REV_REGIONS = ["华东", "华北", "华南", "西部"];

async function getRevenue(base, query = "") {
  const res = await fetch(`${base}/api/v1/revenue${query}`);
  let body = null;
  try {
    body = await res.json();
  } catch (err) {
    body = { parseError: String(err) };
  }
  return { res, body };
}

/** 营收契约形状全量校验（每次请求都跑；返回记录数组便于后续过滤断言）。 */
function validateRevenueEnvelope(tag, { res, body }) {
  const ct = res.headers.get("content-type") || "";
  check(
    `${tag}: HTTP 200 且 content-type=application/json`,
    res.status === 200 && ct.startsWith("application/json"),
    `status=${res.status} content-type=${ct}`
  );

  check(
    `${tag}: 顶层键严格为 {records, meta}`,
    !!body && typeof body === "object" && Object.keys(body).sort().join(",") === "meta,records",
    `实际键=${body ? Object.keys(body).join(",") : body}`
  );

  const recordsOk = Array.isArray(body?.records);
  check(`${tag}: records 是数组`, recordsOk, `实际类型=${Array.isArray(body?.records) ? "array" : typeof body?.records}`);

  const meta = body?.meta;
  const metaOk =
    !!meta &&
    typeof meta === "object" &&
    Object.keys(meta).sort().join(",") === REV_META_KEYS &&
    Number.isInteger(meta.total_rows) &&
    typeof meta.total_revenue === "number" &&
    Number.isFinite(meta.total_revenue) &&
    Number.isInteger(meta.total_orders) &&
    typeof meta.arpu === "number" &&
    Number.isFinite(meta.arpu) &&
    meta.arpu >= 0;
  check(`${tag}: meta 严格为 {total_rows:整数,total_revenue:数,total_orders:整数,arpu:数}`, metaOk, `实际 meta=${JSON.stringify(meta)}`);

  check(
    `${tag}: meta.total_rows === records.length（过滤后条数）`,
    metaOk && recordsOk && meta.total_rows === body.records.length,
    `total_rows=${meta?.total_rows} len=${body?.records?.length}`
  );

  if (recordsOk) {
    const bad = body.records.find(
      (c) =>
        Object.keys(c).sort().join(",") !== REV_ITEM_KEYS ||
        !/^\d{4}-(0[1-9]|1[0-2])$/.test(c.stat_month) ||
        !REV_BIZ_LINES.includes(c.biz_line) ||
        !REV_REGIONS.includes(c.region_name) ||
        typeof c.rev_amount !== "number" ||
        !Number.isFinite(c.rev_amount) ||
        c.rev_amount <= 0 ||
        !Number.isInteger(c.ord_cnt) ||
        c.ord_cnt < 1
    );
    check(
      `${tag}: 每条记录严格为 {stat_month,biz_line,region_name,rev_amount,ord_cnt} 且类型合法（y 侧命名保留）`,
      bad === undefined,
      `违规样例=${JSON.stringify(bad)}`
    );

    // 排序守恒：stat_month ↑ → biz_line ↑ → region 按固定序
    const regionIdx = (r) => REV_REGIONS.indexOf(r);
    let sortedOk = true;
    for (let i = 1; i < body.records.length; i += 1) {
      const a = body.records[i - 1];
      const b = body.records[i];
      if (
        a.stat_month > b.stat_month ||
        (a.stat_month === b.stat_month && a.biz_line > b.biz_line) ||
        (a.stat_month === b.stat_month && a.biz_line === b.biz_line && regionIdx(a.region_name) > regionIdx(b.region_name))
      ) {
        sortedOk = false;
        break;
      }
    }
    check(`${tag}: records 按 (stat_month, biz_line, region) 稳定升序`, sortedOk);

    // meta 汇总一致性（过滤后现算；ARPU = 总营收(万元)×10000 / 订单量）
    const sumRev = body.records.reduce((s, c) => s + c.rev_amount, 0);
    const sumOrd = body.records.reduce((s, c) => s + c.ord_cnt, 0);
    check(
      `${tag}: meta.total_revenue === Σrev_amount（±0.05）`,
      metaOk && Math.abs(meta.total_revenue - sumRev) <= 0.05,
      `meta=${meta?.total_revenue} Σ=${roundFor(sumRev)}`
    );
    check(`${tag}: meta.total_orders === Σord_cnt`, metaOk && meta.total_orders === sumOrd, `meta=${meta?.total_orders} Σ=${sumOrd}`);
    check(
      `${tag}: meta.arpu === total_revenue×10000/total_orders（ARPU 重算，±0.05）`,
      metaOk && (sumOrd === 0 || Math.abs(meta.arpu - (meta.total_revenue * 10000) / sumOrd) <= 0.05),
      `arpu=${meta?.arpu} 期望≈${sumOrd === 0 ? 0 : roundFor((meta.total_revenue * 10000) / sumOrd)}`
    );
  }

  check(
    `${tag}: CORS Access-Control-Allow-Origin 已放行`,
    res.headers.get("access-control-allow-origin") === "*",
    `实际=${res.headers.get("access-control-allow-origin")}`
  );
}

function roundFor(n) {
  return Math.round(n * 100) / 100;
}

const revCellKey = (c) => `${c.stat_month}|${c.biz_line}|${c.region_name}`;
const revKeySet = (j) => new Set(j.body.records.map(revCellKey));
const revMonthSet = (j) => new Set(j.body.records.map((c) => c.stat_month));

async function assertRevenueShapeAndFilters(base) {
  console.log("\n== [冻结实例] 营收端点：形状 / 过滤 / 错误处理 ==");

  const all = await getRevenue(base);
  validateRevenueEnvelope("营收无过滤", all);
  check(
    "营收无过滤: seed 生效，网格完备（24 月 × 4 业务线 × 4 地区 = 384 行）",
    all.body.records.length === 384 && revMonthSet(all).size === 24,
    `len=${all.body.records.length} months=${revMonthSet(all).size}`
  );
  check(
    "营收无过滤: 每个自然月恰 16 行（4 业务线 × 4 地区）",
    [...revMonthSet(all)].every((m) => all.body.records.filter((c) => c.stat_month === m).length === 16)
  );
  const allKeys = revKeySet(all);

  // --- months 过滤（真实生效且可精确计数：网格完备） ---
  const m1 = await getRevenue(base, "?months=1");
  validateRevenueEnvelope("营收 months=1", m1);
  check("营收 months=1: 仅当月（1 个自然月）", revMonthSet(m1).size === 1 && m1.body.records.length === 16, `len=${m1.body.records.length} months=${revMonthSet(m1).size}`);

  const m6 = await getRevenue(base, "?months=6");
  validateRevenueEnvelope("营收 months=6", m6);
  check(
    "营收 months=6: 恰 6 个自然月 × 16 = 96 行",
    revMonthSet(m6).size === 6 && m6.body.records.length === 96,
    `len=${m6.body.records.length} months=${revMonthSet(m6).size}`
  );

  const m12 = await getRevenue(base, "?months=12");
  validateRevenueEnvelope("营收 months=12", m12);
  check(
    "营收 months=12: 恰 12 个自然月 × 16 = 192 行",
    revMonthSet(m12).size === 12 && m12.body.records.length === 192,
    `len=${m12.body.records.length} months=${revMonthSet(m12).size}`
  );
  check(
    "营收 months 嵌套一致：months=1 ⊆ months=6 ⊆ months=12 ⊆ 全量",
    [...revKeySet(m1)].every((k) => revKeySet(m6).has(k)) &&
      [...revKeySet(m6)].every((k) => revKeySet(m12).has(k)) &&
      [...revKeySet(m12)].every((k) => allKeys.has(k))
  );

  // --- segment 过滤 ---
  const saas = await getRevenue(base, "?segment=saas");
  validateRevenueEnvelope("营收 segment=saas", saas);
  check(
    "营收 segment=saas: 每行 biz_line=saas，且 24 月 × 4 地区 = 96 行",
    saas.body.records.every((c) => c.biz_line === "saas") && saas.body.records.length === 96,
    `len=${saas.body.records.length}`
  );
  const segAll = await getRevenue(base, "?segment=all");
  validateRevenueEnvelope("营收 segment=all", segAll);
  check(
    "营收 segment=all: 与无过滤完全一致（按单元格键集）",
    segAll.body.records.length === 384 && [...revKeySet(segAll)].every((k) => allKeys.has(k)) && revKeySet(segAll).size === allKeys.size
  );

  // --- 组合过滤 ---
  const combo = await getRevenue(base, "?months=6&segment=cloud");
  validateRevenueEnvelope("营收 months=6&segment=cloud", combo);
  check(
    "营收组合过滤: 每行 cloud 且在 6 个月内，恰 6 月 × 4 地区 = 24 行",
    combo.body.records.every((c) => c.biz_line === "cloud" && revMonthSet(m6).has(c.stat_month)) && combo.body.records.length === 24,
    `len=${combo.body.records.length}`
  );
  const expectKeys = [...revKeySet(m6)].filter((k) => k.split("|")[1] === "cloud");
  check(
    "营收组合过滤: 恰等于 months=6 ∩ segment=cloud（按单元格键集）",
    revKeySet(combo).size === expectKeys.length && expectKeys.every((k) => revKeySet(combo).has(k)),
    `combo=${revKeySet(combo).size} 交集=${expectKeys.length}`
  );

  // --- 参数校验（400） ---
  for (const bad of ["months=0", "months=25", "months=abc", "months=1.5", "segment=SAAS", "segment=foo"]) {
    const res = await fetch(`${base}/api/v1/revenue?${bad}`);
    const body = await res.json().catch(() => null);
    check(
      `营收非法参数 ${bad} → 400 + error.code=invalid_parameter`,
      res.status === 400 && body?.error?.code === "invalid_parameter",
      `status=${res.status} body=${JSON.stringify(body)}`
    );
  }

  // --- 宽容行为 ---
  const empty = await fetch(`${base}/api/v1/revenue?months=&segment=`);
  check("营收空参数 months=&segment= 视为缺省 → 200", empty.status === 200, `status=${empty.status}`);

  const extra = await fetch(`${base}/api/v1/revenue?foo=bar&months=6`);
  check("营收未知参数被忽略 → 200", extra.status === 200, `status=${extra.status}`);

  const mna = await fetch(`${base}/api/v1/revenue`, { method: "POST" });
  check("POST /api/v1/revenue → 405", mna.status === 405, `status=${mna.status}`);
}

// ---------------------------------------------------------------------------
// [营收端点] 时变性（加速实例）：新订单推高 + 地区占比微移 + ARPU 重算
// ---------------------------------------------------------------------------
async function assertRevenueTimeVariance(base) {
  console.log("\n== [加速实例] 营收时变性：相邻两次请求可见差异（TICK_MS=250）==");

  const a = await getRevenue(base, "?months=1&segment=all");
  validateRevenueEnvelope("营收快照A（当月）", a);
  const regionRevA = new Map();
  for (const c of a.body.records) {
    regionRevA.set(c.region_name, roundFor((regionRevA.get(c.region_name) ?? 0) + c.rev_amount));
  }
  const b12a = await getRevenue(base, "?months=12");

  await sleep(1100); // 至少 3~4 个 tick

  const b = await getRevenue(base, "?months=1&segment=all");
  validateRevenueEnvelope("营收快照B（当月）", b);
  const b12b = await getRevenue(base, "?months=12");

  check(
    "营收时变性: 当月 total_revenue 增长（新订单推高）",
    b.body.meta.total_revenue > a.body.meta.total_revenue,
    `A=${a.body.meta.total_revenue} B=${b.body.meta.total_revenue}`
  );
  check(
    "营收时变性: 当月 total_orders 增长",
    b.body.meta.total_orders > a.body.meta.total_orders,
    `A=${a.body.meta.total_orders} B=${b.body.meta.total_orders}`
  );
  check("营收时变性: 两次响应内容不同（30s 轮询刷新必然可见变化）", JSON.stringify(a.body.records) !== JSON.stringify(b.body.records));

  const regionRevB = new Map();
  for (const c of b.body.records) {
    regionRevB.set(c.region_name, roundFor((regionRevB.get(c.region_name) ?? 0) + c.rev_amount));
  }
  check(
    "营收时变性: 当月各地区营收分布发生变化（地区占比微移可见）",
    [...REV_REGIONS].some((r) => regionRevA.get(r) !== regionRevB.get(r)),
    `A=${JSON.stringify([...regionRevA])} B=${JSON.stringify([...regionRevB])}`
  );
  check(
    "营收时变性: ARPU 随营收/订单重算（两次值不同）",
    b.body.meta.arpu !== a.body.meta.arpu,
    `A=${a.body.meta.arpu} B=${b.body.meta.arpu}`
  );
  check("营收时变性: months=12 视图同步变化（收藏页轮询看到同样的变化）", JSON.stringify(b12a.body.records) !== JSON.stringify(b12b.body.records));
}

// ---------------------------------------------------------------------------
// [通用 mock 端点] json 静态 / mjs 动态 / mtime 重读 / 404（模拟数据自动识别体系）
// ---------------------------------------------------------------------------
async function assertMockEndpoint(base) {
  console.log("\n== [冻结实例] 通用 mock 端点：/api/v1/mock/<tool> ==");

  // --- 读 json：仓库自带的 inventory 样本（静态对象原样返回） ---
  const invRes = await fetch(`${base}/api/v1/mock/list_inventory`);
  const inv = await invRes.json().catch(() => null);
  check(
    "mock json: GET /api/v1/mock/list_inventory 200 且 content-type=application/json",
    invRes.status === 200 && (invRes.headers.get("content-type") || "").startsWith("application/json"),
    `status=${invRes.status} content-type=${invRes.headers.get("content-type")}`
  );
  check(
    "mock json: 静态对象原样返回（items 10~20 行 + meta 汇总一致）",
    Array.isArray(inv?.items) &&
      inv.items.length >= 10 &&
      inv.items.length <= 20 &&
      inv?.meta?.total_skus === inv.items.length &&
      Number.isInteger(inv.meta.low_stock),
    `items=${inv?.items?.length} total_skus=${inv?.meta?.total_skus} low_stock=${inv?.meta?.low_stock}`
  );
  const invBad = inv?.items?.find(
    (t) =>
      Object.keys(t).sort().join(",") !== "item_name,sku_id,stock_qty,updated_at,warehouse_loc" ||
      typeof t.sku_id !== "string" ||
      t.sku_id === "" ||
      typeof t.item_name !== "string" ||
      t.item_name === "" ||
      !Number.isInteger(t.stock_qty) ||
      t.stock_qty < 0 ||
      typeof t.warehouse_loc !== "string" ||
      Number.isNaN(Date.parse(t.updated_at))
  );
  check(
    "mock json: item 结构严格 {sku_id,item_name,stock_qty,warehouse_loc,updated_at} 且类型合法",
    invBad === undefined,
    JSON.stringify(invBad)
  );
  check(
    "mock json: CORS 与缓存头与既有端点一致（Allow-Origin: * + no-store）",
    (invRes.headers.get("access-control-allow-origin") || "") === "*" &&
      (invRes.headers.get("cache-control") || "") === "no-store"
  );
  const invFiltered = await fetch(`${base}/api/v1/mock/list_inventory?warehouse=SH01&foo=bar`);
  check("mock json: 查询参数被忽略（静态文件原样返回）", invFiltered.status === 200, `status=${invFiltered.status}`);

  // --- 404 / 405：不存在的工具、非法名、非 GET ---
  const nf = await fetch(`${base}/api/v1/mock/definitely_no_such_tool`);
  const nfBody = await nf.json().catch(() => null);
  check("mock 404: 未知工具 → 404 + error.code=not_found", nf.status === 404 && nfBody?.error?.code === "not_found", `status=${nf.status} body=${JSON.stringify(nfBody)}`);
  const slash = await fetch(`${base}/api/v1/mock/foo/bar`);
  check("mock 404: 含路径分隔符的非法工具名 → 404", slash.status === 404, `status=${slash.status}`);
  const mna = await fetch(`${base}/api/v1/mock/list_inventory`, { method: "POST" });
  check("mock 405: POST → 405 + Allow: GET, OPTIONS", mna.status === 405 && (mna.headers.get("allow") || "").includes("GET"), `status=${mna.status}`);

  // --- mjs 动态：导出函数每次请求求值（查询参数透传给第一个入参） ---
  const MOCK_DIR = path.join(HERE, "mock-data");
  const dynFile = path.join(MOCK_DIR, "zz_test_dynamic.mjs");
  const precJson = path.join(MOCK_DIR, "zz_test_prec.json");
  const precMjs = path.join(MOCK_DIR, "zz_test_prec.mjs");
  const reloadFile = path.join(MOCK_DIR, "zz_test_reload.json");
  try {
    await fsp.writeFile(
      dynFile,
      [
        "// 测试临时文件（断言结束后自动删除）",
        "export default (params) => ({ items: [], meta: { total_skus: 1, echo: params.foo ?? null } });",
      ].join("\n"),
      "utf8"
    );
    const d1 = await fetch(`${base}/api/v1/mock/zz_test_dynamic?foo=bar`);
    const d1Body = await d1.json().catch(() => null);
    check(
      "mock mjs: GET 200 且导出函数按请求求值（foo=bar → echo=bar）",
      d1.status === 200 && d1Body?.meta?.echo === "bar" && d1Body?.meta?.total_skus === 1,
      `status=${d1.status} body=${JSON.stringify(d1Body)}`
    );
    const d2 = await fetch(`${base}/api/v1/mock/zz_test_dynamic?foo=baz`);
    const d2Body = await d2.json().catch(() => null);
    check(
      "mock mjs: 每次请求动态求值（foo=baz → echo=baz）",
      d2Body?.meta?.echo === "baz",
      `body=${JSON.stringify(d2Body)}`
    );

    // --- json 优先于 mjs：同名工具两种文件并存 ---
    await fsp.writeFile(precJson, JSON.stringify({ winner: "json" }), "utf8");
    await fsp.writeFile(precMjs, "export default { winner: \"mjs\" };\n", "utf8");
    const prec = await fetch(`${base}/api/v1/mock/zz_test_prec`);
    const precBody = await prec.json().catch(() => null);
    check("mock 优先级: <tool>.json 优先于 <tool>.mjs", prec.status === 200 && precBody?.winner === "json", JSON.stringify(precBody));

    // --- mtime 变更后重读：改内容 + 显式推进 mtime → 下一请求反映变化 ---
    await fsp.writeFile(reloadFile, JSON.stringify({ value: 1 }), "utf8");
    const t1 = new Date(Date.now() - 60_000);
    await fsp.utimes(reloadFile, t1, t1); // 固定旧 mtime（保证与修改后的新 mtime 必然不同）
    const r1 = await fetch(`${base}/api/v1/mock/zz_test_reload`);
    const r1Body = await r1.json().catch(() => null);
    check("mock mtime: 首次读取 value=1", r1.status === 200 && r1Body?.value === 1, JSON.stringify(r1Body));
    await fsp.writeFile(reloadFile, JSON.stringify({ value: 2, extra: "热更新" }), "utf8");
    const t2 = new Date();
    await fsp.utimes(reloadFile, t2, t2);
    const r2 = await fetch(`${base}/api/v1/mock/zz_test_reload`);
    const r2Body = await r2.json().catch(() => null);
    check(
      "mock mtime: 文件变更后下一请求重读（value 1 → 2，无需重启）",
      r2.status === 200 && r2Body?.value === 2 && r2Body?.extra === "热更新",
      `body=${JSON.stringify(r2Body)}`
    );
  } finally {
    for (const f of [dynFile, precJson, precMjs, reloadFile]) {
      await fsp.rm(f, { force: true });
    }
  }
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------
async function main() {
  console.log(`[demo/backend/test] 自测开始（Node ${process.version}）`);

  let frozen = null;
  try {
    console.log("启动冻结实例（TICK_MS=3600000，验证形状/过滤/错误处理）…");
    frozen = await startServer(3_600_000);
    await assertShapeAndFilters(frozen.base);
    await assertRevenueShapeAndFilters(frozen.base);
    await assertMockEndpoint(frozen.base);
  } finally {
    if (frozen) await stopServer(frozen.child);
  }

  let fast = null;
  try {
    console.log("\n启动加速实例（TICK_MS=250，验证时变性）…");
    fast = await startServer(250);
    await sleep(600); // 先让演化至少跑 2 个 tick，再取快照 A
    await assertTimeVariance(fast.base);
    await assertRevenueTimeVariance(fast.base);
  } finally {
    if (fast) await stopServer(fast.child);
  }

  if (failed === 0) {
    console.log(`\n全部 ${passed} 项断言通过，退出码 0`);
    process.exit(0);
  }
  console.error(`\n${failed} 项断言失败（通过 ${passed} 项），退出码 1`);
  process.exit(1);
}

main().catch((err) => {
  console.error("[demo/backend/test] 运行失败:", err);
  process.exit(1);
});
