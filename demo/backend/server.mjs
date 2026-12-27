#!/usr/bin/env node
// demo/backend/server.mjs —— 「外部业务系统」REST demo（模拟被集成方后端）。
//
// 用途：为 OpenUI 收藏页「动态 REST 周期刷新」演示提供随时演化、肉眼可见变化的数据源，
//      对应《OpenUI数据绑定与动态REST刷新实现设计方案》§4.2 契约中 backendSchema 的落地，
//      即时序图 11.1 里的 "RS 真实 REST 接口" 一角。含两个示例场景的数据源：
//      工单（/api/v1/tickets）与企业营收 BI（/api/v1/revenue，第二个示例场景），
//      以及通用 mock 端点（/api/v1/mock/<tool>，模拟数据自动识别体系）。
//
// 特性：
//   - 零第三方依赖：仅用 Node.js 内置模块（node:http），ESM .mjs，无需 install。
//   - GET /api/v1/tickets?days=<n>&status=<open|closed>：过滤真实生效。
//   - 响应形状严格：{"list":[{"id","subject","created_at","amount","status"}],"meta":{"total"}}
//     （created_at 保持后端 snake_case —— 与 DSL 侧投影名 title/day 刻意不同，
//      y→x 映射只发生在前端适配器一处，这正是本 demo 要演示的价值。）
//   - GET /api/v1/revenue?months=<1..24>&segment=<all|cloud|hardware|saas|service>：
//     多字段/多指标网格数据（stat_month × biz_line × region_name 单元格），
//     形状严格：{"records":[{stat_month,biz_line,region_name,rev_amount,ord_cnt}],
//     "meta":{total_rows,total_revenue,total_orders,arpu}}（y 侧命名同样刻意不同于 x 侧）。
//   - GET /api/v1/mock/<tool>：通用 mock 端点（模拟数据自动识别体系）—— 从
//     mock-data/ 目录读 <tool>.json（静态对象原样返回）或 <tool>.mjs（模块导出
//     数据或返回数据的函数，每次请求动态求值）；带 mtime 缓存（文件变更即重读
//     —— 人工改 JSON 后下个轮询周期生效）；未找到 404；目录不存在时自动创建。
//   - 内存 store + 定时演化（两个场景各自演化，互不干扰）：相邻两次请求结果必然不同，
//     30s 轮询刷新肉眼可见。
//   - CORS：允许 localhost 前端 dev 直连（预检已放行 Content-Type / Authorization 头）。
//
// 启动：node demo/backend/server.mjs（默认 http://127.0.0.1:3999，详见 README.md）

import http from "node:http";
import { promises as fsp } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// ---------------------------------------------------------------------------
// 配置（环境变量可覆盖，说明见 README.md）
// ---------------------------------------------------------------------------
function readIntEnv(raw, fallback, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (raw === undefined || raw === "") return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
}

const HOST = process.env.HOST ?? "127.0.0.1";
const PORT = readIntEnv(process.env.PORT, 3999, { min: 0, max: 65535 }); // 0 = 随机端口（启动日志打印实际值）
const TICK_MS = readIntEnv(process.env.TICK_MS, 5000, { min: 100, max: 3_600_000 });
const MAX_TICKETS = readIntEnv(process.env.MAX_TICKETS, 500, { min: 10, max: 1_000_000 });

const DAY_MS = 86_400_000;

// ---------------------------------------------------------------------------
// 内存工单 store
// ---------------------------------------------------------------------------
const SUBJECTS = [
  "VPN 连接频繁掉线",
  "打印机无法识别墨盒",
  "报销单审批流程卡住",
  "会议室预订系统报错",
  "门禁权限申请",
  "笔记本电池鼓包",
  "邮箱收不到外部邮件",
  "考勤系统补签",
  "办公软件许可证过期",
  "显示器闪烁",
  "内部 Wiki 无法登录",
  "视频会议杂音",
  "键盘进水失灵",
  "工牌补办",
  "差旅机票改签",
];

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function randInt(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

let idCounter = 0;

function nextId() {
  idCounter += 1;
  return `TCK-${String(idCounter).padStart(4, "0")}`;
}

function newTicket({ ageDays = 0, status = "open" } = {}) {
  return {
    id: nextId(),
    subject: pick(SUBJECTS),
    created_at: new Date(Date.now() - ageDays * DAY_MS).toISOString(),
    amount: round2(randInt(80, 5200) + Math.random()),
    status,
  };
}

// 初始 seed：24 张工单，创建时间带抖动铺满最近 30 天（i=0 ≈ 刚创建 … i=23 ≈ 30 天前）；
// 越新的越可能 open、越老的越可能 closed —— 保证 days=1/7/30 与 status 过滤都有区分度。
function seedStore() {
  const store = [];
  for (let i = 0; i < 24; i += 1) {
    const ageDays = (30 * i) / 23 + Math.random() * 0.9;
    const status =
      ageDays > 8
        ? Math.random() < 0.75
          ? "closed"
          : "open"
        : ageDays > 2
          ? Math.random() < 0.45
            ? "closed"
            : "open"
          : Math.random() < 0.15
            ? "closed"
            : "open";
    store.push(newTicket({ ageDays, status }));
  }
  return store;
}

const store = seedStore();
let tickCount = 0;
let lastAdded = null; // 上一 tick 新增的工单（下一个 tick 对它做「估价核定」）

// ---------------------------------------------------------------------------
// 数据演化（演示「动态刷新」的关键：相邻两次请求必然不同）
// 每个 tick（默认 5s，TICK_MS 可调）：
//   1. 必定新增 1 张 open 工单（created_at = 当前时刻）→ list 必然变长；
//   2. 上一 tick 新增的工单做一次「估价核定」：amount × (1 ± 2%~10%) → 新工单金额必变一次；
//   3. 每 3 个 tick 关闭最老的一张 open 工单（保底留 1 张）→ 演示 status 翻转；
//   4. 超过 MAX_TICKETS 时按 created_at 丢弃最老工单，防止内存无限增长。
// ---------------------------------------------------------------------------
function tick() {
  tickCount += 1;

  // 2) 估价核定：仅作用于上一 tick 的新工单（保证「新增后金额必变一次」可确定性演示）
  if (lastAdded) {
    const drift = 0.02 + Math.random() * 0.08; // 2%~10%
    const sign = Math.random() < 0.5 ? -1 : 1;
    lastAdded.amount = round2(Math.max(0.01, lastAdded.amount * (1 + sign * drift)));
  }

  // 1) 新增工单
  const added = newTicket({ ageDays: 0, status: "open" });
  store.push(added);
  lastAdded = added;

  // 3) 每 3 个 tick 关闭最老的 open 工单
  if (tickCount % 3 === 0) {
    const openTickets = store.filter((t) => t.status === "open");
    if (openTickets.length > 1) {
      let oldest = openTickets[0];
      for (const t of openTickets) {
        if (Date.parse(t.created_at) < Date.parse(oldest.created_at)) oldest = t;
      }
      oldest.status = "closed";
    }
  }

  // 4) 容量上限
  while (store.length > MAX_TICKETS) {
    let oldestIdx = 0;
    for (let i = 1; i < store.length; i += 1) {
      if (Date.parse(store[i].created_at) < Date.parse(store[oldestIdx].created_at)) oldestIdx = i;
    }
    store.splice(oldestIdx, 1);
  }
}

// ---------------------------------------------------------------------------
// 内存营收 BI store（第二个示例场景「企业营收 BI」——复杂注入数据演示）
//
// 与工单 store 同进程共存但互不干扰（工单端点行为完全不变）：
//   - 网格数据：每行 = (stat_month × biz_line × region_name) 单元格，rev_amount 单位万元；
//   - y 侧字段刻意与 x 侧不同（stat_month/biz_line/region_name/rev_amount/ord_cnt
//     vs month/segment/region/revenue/orders）—— y→x 投影只发生在前端适配器一处；
//   - 时变演化：当前月新订单推高营收 + 同业务线内地区占比微移 + ARPU 按请求重算，
//     保证相邻两次调用可见差异（30s 轮询可演示）。
// ---------------------------------------------------------------------------
const REV_BIZ_LINES = ["cloud", "hardware", "saas", "service"]; // 业务线 key（排序稳定）
const REV_REGIONS = ["华东", "华北", "华南", "西部"]; // 地区名（排序稳定）
const REV_MONTHS_SEEDED = 24; // 预置 24 个自然月
const REV_MAX_MONTHS = 24; // months 参数上限

/** 每条业务线基线：单区月订单量区间 / 客单价（万元）——演示数据纯虚构。 */
const REV_BIZ_BASE = {
  saas: { orders: [8, 25], price: 9.5 },
  cloud: { orders: [5, 15], price: 18 },
  service: { orders: [10, 30], price: 3.2 },
  hardware: { orders: [3, 10], price: 15 },
};

/** 当前日期往前 offset 个自然月的 "YYYY-MM" 键。 */
function monthKey(offset = 0) {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** "YYYY-MM" → 全局月序号（用于月份窗口比较与排序）。 */
function monthIndex(key) {
  const [y, m] = key.split("-").map(Number);
  return y * 12 + (m - 1);
}

const revCellKey = (month, biz, region) => `${month}|${biz}|${region}`;

/** 生成一个网格单元格（一个月 × 业务线 × 地区）。partial=true 表示当月只跑了一部分。 */
function newRevenueCell(month, biz, region, { partial = false } = {}) {
  const base = REV_BIZ_BASE[biz];
  const offset = monthIndex(monthKey(0)) - monthIndex(month); // 0 = 当月
  const trend = 1 + 0.006 * (REV_MONTHS_SEEDED - 1 - offset); // 越近的月份基线越高（趋势）
  const partialFactor = partial ? 0.35 + Math.random() * 0.25 : 1;
  const ordCnt = Math.max(
    1,
    Math.round(randInt(base.orders[0], base.orders[1]) * trend * partialFactor),
  );
  return {
    stat_month: month,
    biz_line: biz,
    region_name: region,
    rev_amount: round2(ordCnt * base.price * (0.85 + Math.random() * 0.3)),
    ord_cnt: ordCnt,
  };
}

function seedRevenueStore() {
  const store = new Map();
  for (let offset = REV_MONTHS_SEEDED - 1; offset >= 0; offset -= 1) {
    const month = monthKey(offset);
    for (const biz of REV_BIZ_LINES) {
      for (const region of REV_REGIONS) {
        store.set(revCellKey(month, biz, region), newRevenueCell(month, biz, region, { partial: offset === 0 }));
      }
    }
  }
  return store;
}

const revStore = seedRevenueStore();

/** 取单元格；跨月后当月格缺失时按当月规格补建（演示服务不需严格对齐自然月）。 */
function revenueCell(month, biz, region) {
  const key = revCellKey(month, biz, region);
  let cell = revStore.get(key);
  if (!cell) {
    cell = newRevenueCell(month, biz, region);
    revStore.set(key, cell);
  }
  return cell;
}

/**
 * 营收演化（每 tick，与工单 tick 同节奏）：
 *   1. 当前月新订单：随机 1~2 个（业务线 × 地区）格子加 1~3 单 → 营收/订单量齐涨；
 *   2. 地区占比微移：同一业务线内从随机地区转移 0.5%~2% 当月营收到另一地区（总额不变）；
 *   3. ARPU 不落库：请求时按过滤结果重算（meta.arpu），营收/订单一变即随动。
 */
function revenueTick() {
  const month = monthKey(0);

  // 1) 新订单推高当前月
  const bumps = randInt(1, 2);
  for (let i = 0; i < bumps; i += 1) {
    const cell = revenueCell(month, pick(REV_BIZ_LINES), pick(REV_REGIONS));
    const addOrders = randInt(1, 3);
    cell.ord_cnt += addOrders;
    cell.rev_amount = round2(
      cell.rev_amount + addOrders * REV_BIZ_BASE[cell.biz_line].price * (0.9 + Math.random() * 0.25),
    );
  }

  // 2) 地区占比微移（同一业务线内 src → dst）
  const biz = pick(REV_BIZ_LINES);
  const regions = [...REV_REGIONS];
  const srcRegion = regions.splice(Math.floor(Math.random() * regions.length), 1)[0];
  const dstRegion = regions[Math.floor(Math.random() * regions.length)];
  const srcCell = revenueCell(month, biz, srcRegion);
  const dstCell = revenueCell(month, biz, dstRegion);
  const move = round2(srcCell.rev_amount * (0.005 + Math.random() * 0.015));
  if (move > 0) {
    srcCell.rev_amount = round2(Math.max(0.01, srcCell.rev_amount - move));
    dstCell.rev_amount = round2(dstCell.rev_amount + move);
  }
}

const tickTimer = setInterval(() => {
  tick();
  revenueTick();
}, TICK_MS);
tickTimer.unref(); // 不阻止进程退出（由 HTTP 服务句柄负责保活）

// ---------------------------------------------------------------------------
// 通用 mock 端点（模拟数据自动识别体系）：GET /api/v1/mock/<tool>
//
// 人工补充模拟数据的后台数据源：契约 rest.path 指到 /api/v1/mock/<tool>，再往
// mock-data/ 目录放 <tool>.json（静态对象，原样返回）或 <tool>.mjs（模块导出
// 数据或返回数据的函数，每次请求动态求值）。带 mtime 缓存 —— 文件内容变更后
// 下一个请求即重读（人工改 JSON 后下个轮询周期生效）；未找到 404；目录不存在
// 时自动创建。零第三方依赖，与工单/营收端点同进程同 CORS 策略。
// ---------------------------------------------------------------------------
const MOCK_DATA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "mock-data");

/** 工具名白名单：字母/数字开头，仅允许 字母/数字/下划线/连字符（拒绝路径穿越）。 */
const MOCK_TOOL_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/** mtime 缓存：json 缓存解析结果；mjs 缓存已导入模块（mtimeMs 变化才重新 import）。 */
const mockCache = new Map(); // key: "json:<tool>" | "mjs:<tool>" → { mtimeMs, size, data?, mod? }
let mockDirEnsured = false;

async function ensureMockDir() {
  if (mockDirEnsured) return;
  await fsp.mkdir(MOCK_DATA_DIR, { recursive: true }); // 目录不存在时自动创建
  mockDirEnsured = true;
}

/** 读某工具的 mock 数据：json 优先于 mjs；两者皆无返回 undefined（→ 404）。 */
async function loadMockData(tool, searchParams) {
  await ensureMockDir();

  const jsonPath = path.join(MOCK_DATA_DIR, `${tool}.json`);
  let stat = null;
  try {
    stat = await fsp.stat(jsonPath);
  } catch {
    /* 无 .json，继续找 .mjs */
  }
  if (stat?.isFile()) {
    const key = `json:${tool}`;
    const hit = mockCache.get(key);
    if (hit && hit.mtimeMs === stat.mtimeMs && hit.size === stat.size) return hit.data;
    const data = JSON.parse(await fsp.readFile(jsonPath, "utf8")); // 静态对象，原样返回
    mockCache.set(key, { mtimeMs: stat.mtimeMs, size: stat.size, data });
    return data;
  }

  const mjsPath = path.join(MOCK_DATA_DIR, `${tool}.mjs`);
  try {
    stat = await fsp.stat(mjsPath);
  } catch {
    stat = null;
  }
  if (stat?.isFile()) {
    const key = `mjs:${tool}`;
    const hit = mockCache.get(key);
    let mod = hit && hit.mtimeMs === stat.mtimeMs && hit.size === stat.size ? hit.mod : null;
    if (!mod) {
      // cache-busting 查询串强制 Node 重读已变更的 ESM 模块（import 有模块级缓存）
      mod = await import(`${pathToFileURL(mjsPath).href}?v=${stat.mtimeMs}`);
      mockCache.set(key, { mtimeMs: stat.mtimeMs, size: stat.size, mod });
    }
    // 支持两种导出：export default <数据|函数> 或 export const data = <数据|函数>
    const exported = mod.default ?? mod.data ?? null;
    if (exported === null) {
      throw new Error(`${tool}.mjs 必须以 export default 或 export const data 导出数据/函数`);
    }
    // 函数则每次请求动态求值（透传查询参数对象，如 { warehouse: "SH01" }）
    return typeof exported === "function"
      ? await exported(Object.fromEntries(searchParams.entries()))
      : exported;
  }

  return undefined;
}

function listMock(url, res) {
  let tool;
  try {
    tool = decodeURIComponent(url.pathname.slice("/api/v1/mock/".length));
  } catch {
    tool = "";
  }
  if (!MOCK_TOOL_RE.test(tool)) {
    return sendJson(res, 404, {
      error: { code: "not_found", message: `no mock data for tool '${tool}' (expected mock-data/${tool}.json or .mjs)` },
    });
  }

  loadMockData(tool, url.searchParams)
    .then((data) => {
      if (data === undefined) {
        return sendJson(res, 404, {
          error: {
            code: "not_found",
            message: `no mock data for tool '${tool}' (expected mock-data/${tool}.json or .mjs)`,
          },
        });
      }
      return sendJson(res, 200, data);
    })
    .catch((err) => {
      sendJson(res, 500, {
        error: { code: "mock_data_error", message: err instanceof Error ? err.message : String(err) },
      });
    });
}

// ---------------------------------------------------------------------------
// HTTP：路由 + CORS + 契约形状
// ---------------------------------------------------------------------------
function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
  };
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store", // 轮询演示必须绕过任何 HTTP 缓存
    ...corsHeaders(),
  });
  res.end(body);
}

function badRequest(res, message) {
  sendJson(res, 400, { error: { code: "invalid_parameter", message } });
}

const SERVICE_INFO = {
  service: "ticket-system-demo",
  version: 1,
  description:
    "外部业务系统 REST demo（工单 + 企业营收 BI，数据随时演化，用于演示 OpenUI 收藏页动态刷新）",
  endpoints: [
    {
      method: "GET",
      path: "/api/v1/tickets",
      query: {
        days: "整数 1..365：仅返回最近 n 天内创建的工单（可省略；空串视为省略）",
        status: "open | closed：按状态过滤（可省略；大小写敏感）",
      },
      response: '{ "list": [{ "id", "subject", "created_at", "amount", "status" }], "meta": { "total" } }',
    },
    {
      method: "GET",
      path: "/api/v1/revenue",
      query: {
        months: "整数 1..24：仅返回最近 n 个自然月（含当月；可省略；空串视为省略）",
        segment:
          "all | cloud | hardware | saas | service：按业务线过滤（可省略；大小写敏感）",
      },
      response:
        '{ "records": [{ "stat_month", "biz_line", "region_name", "rev_amount", "ord_cnt" }], "meta": { "total_rows", "total_revenue", "total_orders", "arpu" } }',
    },
    {
      method: "GET",
      path: "/api/v1/mock/{tool}",
      query: {
        "<筛选参数>": "透传给 <tool>.mjs 导出函数的第一个参数（<tool>.json 静态文件忽略）",
      },
      response:
        "mock-data/<tool>.json 的原样内容（或 <tool>.mjs 导出的数据/函数返回值；mtime 缓存，文件变更即重读）",
    },
  ],
  note:
    "created_at/stat_month/biz_line/region_name/rev_amount 等均为后端（y 侧）命名，与 DSL 侧投影名刻意不同 —— y→x 映射只发生在前端适配器。",
  tickMs: TICK_MS,
};

function listTickets(url, res) {
  const daysRaw = url.searchParams.get("days");
  const statusRaw = url.searchParams.get("status");

  let days = null;
  if (daysRaw) {
    if (!/^\d+$/.test(daysRaw) || Number(daysRaw) < 1 || Number(daysRaw) > 365) {
      return badRequest(res, "days must be an integer in 1..365 (days of history to include)");
    }
    days = Number(daysRaw);
  }

  let status = null;
  if (statusRaw) {
    if (statusRaw !== "open" && statusRaw !== "closed") {
      return badRequest(res, "status must be exactly 'open' or 'closed' (case-sensitive)");
    }
    status = statusRaw;
  }

  const now = Date.now();
  const list = store
    .filter((t) => status === null || t.status === status)
    .filter((t) => days === null || Date.parse(t.created_at) >= now - days * DAY_MS)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));

  // 契约形状（严格）：{"list":[...],"meta":{"total":<过滤后条数>}}
  sendJson(res, 200, { list, meta: { total: list.length } });
}

// ---------------------------------------------------------------------------
// 营收端点：GET /api/v1/revenue?months=<1..24>&segment=<all|cloud|hardware|saas|service>
// 形状严格：{"records":[...按 stat_month,biz_line,region_name 升序...],"meta":{汇总}}。
// months/segment 过滤真实生效；非法参数 400；meta 汇总按过滤后结果现算（ARPU 重算）。
// ---------------------------------------------------------------------------
const REVENUE_SEGMENTS = ["all", ...REV_BIZ_LINES];

function listRevenue(url, res) {
  const monthsRaw = url.searchParams.get("months");
  const segmentRaw = url.searchParams.get("segment");

  let months = null;
  if (monthsRaw) {
    if (!/^\d+$/.test(monthsRaw) || Number(monthsRaw) < 1 || Number(monthsRaw) > REV_MAX_MONTHS) {
      return badRequest(
        res,
        `months must be an integer in 1..${REV_MAX_MONTHS} (recent calendar months to include)`,
      );
    }
    months = Number(monthsRaw);
  }

  let segment = null;
  if (segmentRaw) {
    if (!REVENUE_SEGMENTS.includes(segmentRaw)) {
      return badRequest(
        res,
        `segment must be one of ${REVENUE_SEGMENTS.map((s) => `'${s}'`).join(" | ")} (case-sensitive)`,
      );
    }
    segment = segmentRaw;
  }

  const currentIdx = monthIndex(monthKey(0));
  const records = [...revStore.values()]
    .filter((c) => months === null || monthIndex(c.stat_month) >= currentIdx - (months - 1))
    .filter((c) => segment === null || segment === "all" || c.biz_line === segment)
    .sort((a, b) => {
      if (a.stat_month !== b.stat_month) return a.stat_month < b.stat_month ? -1 : 1;
      if (a.biz_line !== b.biz_line) return a.biz_line < b.biz_line ? -1 : 1;
      return REV_REGIONS.indexOf(a.region_name) - REV_REGIONS.indexOf(b.region_name);
    });

  let totalRevenue = 0;
  let totalOrders = 0;
  for (const c of records) {
    totalRevenue += c.rev_amount;
    totalOrders += c.ord_cnt;
  }
  totalRevenue = round2(totalRevenue);

  // 契约形状（严格）：{"records":[...],"meta":{total_rows,total_revenue,total_orders,arpu}}
  sendJson(res, 200, {
    records,
    meta: {
      total_rows: records.length,
      total_revenue: totalRevenue,
      total_orders: totalOrders,
      arpu: totalOrders > 0 ? round2((totalRevenue * 10000) / totalOrders) : 0,
    },
  });
}

const server = http.createServer((req, res) => {
  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host ?? "127.0.0.1"}`);
  } catch {
    return sendJson(res, 400, { error: { code: "bad_request", message: "unparseable request target" } });
  }

  if (req.method === "OPTIONS") {
    res.writeHead(204, corsHeaders());
    return res.end();
  }

  if (req.method === "GET" && (url.pathname === "/" || url.pathname === "")) {
    return sendJson(res, 200, SERVICE_INFO);
  }

  if (url.pathname === "/api/v1/tickets") {
    if (req.method === "GET") return listTickets(url, res);
    res.setHeader("Allow", "GET, OPTIONS");
    return sendJson(res, 405, {
      error: { code: "method_not_allowed", message: `${req.method} is not supported here` },
    });
  }

  if (url.pathname === "/api/v1/revenue") {
    if (req.method === "GET") return listRevenue(url, res);
    res.setHeader("Allow", "GET, OPTIONS");
    return sendJson(res, 405, {
      error: { code: "method_not_allowed", message: `${req.method} is not supported here` },
    });
  }

  if (url.pathname.startsWith("/api/v1/mock/")) {
    if (req.method === "GET") return listMock(url, res);
    res.setHeader("Allow", "GET, OPTIONS");
    return sendJson(res, 405, {
      error: { code: "method_not_allowed", message: `${req.method} is not supported here` },
    });
  }

  return sendJson(res, 404, {
    error: { code: "not_found", message: `no route for ${req.method} ${url.pathname}` },
  });
});

server.listen(PORT, HOST, () => {
  const { port } = server.address();
  console.log(`[backend-demo] 外部业务系统 REST 服务已启动: http://${HOST}:${port}`);
  console.log(
    `[backend-demo] 数据每 ${TICK_MS}ms 演化一次；接口: GET /api/v1/tickets?days=7&status=open · GET /api/v1/revenue?months=12&segment=all`,
  );
});

server.on("error", (err) => {
  if (err && err.code === "EADDRINUSE") {
    console.error(`[backend-demo] 端口 ${HOST}:${PORT} 已被占用（可用 PORT=xxxx node server.mjs 换端口）`);
  } else {
    console.error("[backend-demo] 服务器错误:", err);
  }
  process.exit(1);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    clearInterval(tickTimer);
    server.closeAllConnections?.();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
  });
}
