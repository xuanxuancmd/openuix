/**
 * MOCK_LLM 确定性生成器（无 API Key 默认启用）。
 *
 * 约束（任务契约）：
 *   - 输出必须引用契约字段（工单：title/day/amount/status + 标量 total；
 *     营收：month/segment/region/revenue/orders + 标量 totalRevenue/totalOrders/arpu）；
 *   - 每个场景都故意包含一个错误字段（后端字段名，契约别名表可修），
 *     用于演示 剥离→repair→validate 修复链：
 *       工单：data.rows.subject（y 侧）→ title；营收：datarevenue.rows.rev_amount（y 侧）→ revenue；
 *   - 故意自带越权数据层（$声明 + Query 语句），演示 stripDataLayer 剥离；
 *   - root 保持第一条语句（官方流式约定）；数据层漂移写在 root 之后；
 *   - 纯函数：同 prompt 永远得到同一输出，零外部依赖、零随机。
 *
 * 模板按（场景 × 提示词关键词）分支（看板/多图表 / 图表 / 表格），分支本身确定性。
 * 营收场景组件树刻意覆盖多图表/多指标/筛选联动（第二个示例场景的复杂度来源）：
 * LineChart 月度趋势 + Series、BarChart 业务线对比、PieChart 地区占比 + Slice、
 * KPI 卡（@Sum/@Avg/@Round）、Table 明细、Select 筛选联动、手动刷新 Button + @Run。
 *
 * 注：契约 modelView.var 受模块校验约束为全小写标识符（PascalCase 会被词法器
 * 切成组件名 token），故营收变量名为 datarevenue（唯一化，避免与工单的 data 冲突）。
 */

import type { ScenarioId } from "./contract";

/** 越权数据层（工单）：模仿"模型忘了 S1 禁令自己写数据层"的典型输出（会被 stripDataLayer 剥离）。 */
const UNAUTHORIZED_DATA_LAYER = [
  `$days = "30"`,
  `data = Query("list_tickets", {days: $days, status: $status}, {rows: [], total: 0}, 30)`,
].join("\n");

/** 越权数据层（营收）：同样会被剥离 —— 3 条（$months、$segment、datarevenue）。 */
const REVENUE_UNAUTHORIZED_DATA_LAYER = [
  `$months = "24"`,
  `$segment = "all"`,
  `datarevenue = Query("list_revenue", {months: $months, segment: $segment}, {"rows":[],"totalRevenue":0,"totalOrders":0,"arpu":0}, 30)`,
].join("\n");

/** 契约字段的错误引用：subject 是后端字段名（y 侧），契约 x 名为 title。 */
const WRONG_FIELD_LINE = `titleCol = Col("主题", data.rows.subject)`;

/** 契约字段的错误引用：rev_amount 是后端字段名（y 侧），契约 x 名为 revenue。 */
const REVENUE_WRONG_FIELD_LINE = `revenueCol = Col("营收（万元）", datarevenue.rows.rev_amount, "number")`;

/** 过滤器（Select 的 value 槽绑定契约状态 $days/$status —— 官方绑定槽位）。
 *  options 先定义再被 Select 引用（官方规则 4：先定义后使用，避免流式期必填参为 null）。 */
const SHARED_FILTERS = [
  `dayOptions = [SelectItem("7", "近7天"), SelectItem("30", "近30天")]`,
  `statusOptions = [SelectItem("open", "未处理"), SelectItem("closed", "已关闭")]`,
  `filters = Stack([daysSelect, statusSelect], "row", "m")`,
  `daysSelect = Select("days", dayOptions, "时间范围", null, $days)`,
  `statusSelect = Select("status", statusOptions, "状态", null, $status)`,
].join("\n");

const headerLine = (title: string, description: string) =>
  `header = InlineHeader("${title}", "${description} · 契约字段驱动")`;

const rootLine = (children: string[]) => `root = Stack([${children.join(", ")}], "column", "l")`;

// ── 工单场景模板（与既有行为一致，零改动复用） ──────────────────────────────────

/** 模板 A：默认看板（KPI + 明细表格；titleCol 携带故意错误字段）。 */
const DASHBOARD = [
  rootLine(["header", "filters", "kpiRow", "tableCard"]),
  UNAUTHORIZED_DATA_LAYER,
  headerLine("工单看板", "tool list_tickets"),
  SHARED_FILTERS,
  `kpiRow = Stack([totalCard, openCard, sumCard], "row", "m")
totalCard = Card([TextContent("工单总数", "small"), TextContent("" + data.total, "large-heavy")])
openCard = Card([TextContent("未处理数量", "small"), TextContent("" + @Count(@Filter(data.rows, "status", "==", "open")), "large-heavy")])
sumCard = Card([TextContent("金额合计", "small"), TextContent("" + @Sum(data.rows.amount), "large-heavy")])
tableCard = Card([CardHeader("工单明细", "按契约字段投影渲染"), ticketTable])
ticketTable = Table([titleCol, dayCol, amountCol, statusCol])
${WRONG_FIELD_LINE}
dayCol = Col("创建时间", data.rows.day)
amountCol = Col("金额", data.rows.amount, "number")
statusCol = Col("状态", statusTags)
statusTags = @Each(data.rows, "t", Tag(t.status, null, "sm", t.status == "open" ? "success" : "danger"))`,
].join("\n");

/** 模板 B：图表变体（金额趋势 + 汇总表格）。 */
const CHART = [
  rootLine(["header", "filters", "chartCard", "kpiRow", "tableCard"]),
  UNAUTHORIZED_DATA_LAYER,
  headerLine("工单金额趋势", "tool list_tickets"),
  SHARED_FILTERS,
  `chartCard = Card([CardHeader("金额趋势", "按创建时间"), amountChart])
amountChart = LineChart(data.rows.day, [Series("金额", data.rows.amount)])
kpiRow = Stack([totalCard, avgCard], "row", "m")
totalCard = Card([TextContent("工单总数", "small"), TextContent("" + data.total, "large-heavy")])
avgCard = Card([TextContent("平均金额", "small"), TextContent("" + @Avg(data.rows.amount), "large-heavy")])
tableCard = Card([CardHeader("工单明细", "按契约字段投影渲染"), ticketTable])
ticketTable = Table([titleCol, dayCol, amountCol])
${WRONG_FIELD_LINE}
dayCol = Col("创建时间", data.rows.day)
amountCol = Col("金额", data.rows.amount, "number")`,
].join("\n");

/** 模板 C：纯表格（轻量变体）。 */
const TABLE_ONLY = [
  rootLine(["header", "filters", "totalCard", "tableCard"]),
  UNAUTHORIZED_DATA_LAYER,
  headerLine("工单列表", "tool list_tickets"),
  SHARED_FILTERS,
  `totalCard = Card([TextContent("工单总数", "small"), TextContent("" + data.total, "large-heavy")])
tableCard = Card([CardHeader("工单明细", "按契约字段投影渲染"), ticketTable])
ticketTable = Table([titleCol, dayCol, amountCol, statusCol])
${WRONG_FIELD_LINE}
dayCol = Col("创建时间", data.rows.day)
amountCol = Col("金额", data.rows.amount, "number")
statusCol = Col("状态", statusTags)
statusTags = @Each(data.rows, "t", Tag(t.status, null, "sm", t.status == "open" ? "success" : "danger"))`,
].join("\n");

// ── 营收场景模板（第二个示例场景：复杂注入数据 / 多图表 / 筛选联动） ────────────

/** 营收过滤器：时间范围 + 业务线筛选（$months/$segment 双向绑定）+ 手动刷新按钮（@Run 强制重取）。 */
const REVENUE_SHARED_FILTERS = [
  `monthOptions = [SelectItem("6", "近6个月"), SelectItem("12", "近12个月"), SelectItem("24", "近24个月")]`,
  `segmentOptions = [SelectItem("all", "全部业务线"), SelectItem("saas", "SaaS 订阅"), SelectItem("cloud", "云基础设施"), SelectItem("service", "专业服务"), SelectItem("hardware", "智能硬件")]`,
  `filters = Stack([monthsSelect, segmentSelect, refreshBtn], "row", "m")`,
  `monthsSelect = Select("months", monthOptions, "时间范围", null, $months)`,
  `segmentSelect = Select("segment", segmentOptions, "业务线", null, $segment)`,
  `refreshBtn = Button("立即刷新", Action([@Run(datarevenue)]), "secondary")`,
].join("\n");

/** 营收 KPI：@Sum/@Avg/@Round 聚合 datarevenue.rows.revenue + 契约标量汇总。 */
const REVENUE_KPI = [
  `kpiRow = Stack([revenueCard, ordersCard, arpuCard, avgCard], "row", "m")
revenueCard = Card([TextContent("营收合计（万元）", "small"), TextContent("" + @Round(@Sum(datarevenue.rows.revenue), 1), "large-heavy")])
ordersCard = Card([TextContent("订单总量", "small"), TextContent("" + datarevenue.totalOrders, "large-heavy")])
arpuCard = Card([TextContent("客单价 ARPU（元）", "small"), TextContent("" + @Round(datarevenue.arpu, 2), "large-heavy")])
avgCard = Card([TextContent("行均营收（万元）", "small"), TextContent("" + @Round(@Avg(datarevenue.rows.revenue), 1), "large-heavy")])`,
].join("\n");

/** 月度趋势（LineChart + Series）：取华东大区 × 数据中首个业务线 —— 每“月 × 业务线 × 地区”一行，
 *  过滤到单业务线单地区后每月恰一行，趋势线不重样；筛选状态变化时整链自动重算。 */
const REVENUE_TREND = [
  `lineCard = Card([CardHeader("月度营收趋势", "华东大区 · 首个业务线"), trendChart])
trendChart = LineChart(trendRows.month, [Series("营收（万元）", trendRows.revenue)], "natural", "月份", "营收（万元）")
trendRows = @Filter(@Filter(datarevenue.rows, "segment", "==", firstSegment), "region", "==", "华东")
firstSegment = @First(datarevenue.rows.segment)`,
].join("\n");

/** 业务线对比（BarChart）+ 地区占比（PieChart + Slice，最新月份）。
 *  聚合靠数组 pluck：@Filter(...).revenue 取出该维度全部行的营收数组，再交给 @Sum。 */
const REVENUE_BAR_PIE = [
  `barPieRow = Stack([barCard, pieCard], "row", "m")
barCard = Card([CardHeader("业务线对比", "最新月份 · 全区域合计"), bizBar])
bizBar = BarChart(["SaaS 订阅", "云基础设施", "专业服务", "智能硬件"], [Series("营收（万元）", [saasRev, cloudRev, serviceRev, hardwareRev])], "grouped", "业务线", "营收（万元）")
saasRev = @Sum(@Filter(latestRows, "segment", "==", "saas").revenue)
cloudRev = @Sum(@Filter(latestRows, "segment", "==", "cloud").revenue)
serviceRev = @Sum(@Filter(latestRows, "segment", "==", "service").revenue)
hardwareRev = @Sum(@Filter(latestRows, "segment", "==", "hardware").revenue)
latestRows = @Filter(datarevenue.rows, "month", "==", latestMonth)
latestMonth = @Last(datarevenue.rows.month)
pieCard = Card([CardHeader("地区占比", "最新月份 · 营收占比"), regionPie])
regionPie = PieChart(regionSlices, null, "donut")
regionSlices = [Slice("华东", @Sum(@Filter(latestRows, "region", "==", "华东").revenue)), Slice("华北", @Sum(@Filter(latestRows, "region", "==", "华北").revenue)), Slice("华南", @Sum(@Filter(latestRows, "region", "==", "华南").revenue)), Slice("西部", @Sum(@Filter(latestRows, "region", "==", "西部").revenue))]`,
].join("\n");

/** 明细表格（revenueCol 携带故意错误字段 rev_amount —— y 侧后端字段名）。 */
const REVENUE_TABLE = [
  `tableCard = Card([CardHeader("月度明细", "按契约字段投影渲染"), revenueTable])
revenueTable = Table([monthCol, segmentCol, regionCol, revenueCol, ordersCol])
monthCol = Col("月份", datarevenue.rows.month)
segmentCol = Col("业务线", datarevenue.rows.segment)
regionCol = Col("地区", datarevenue.rows.region)
${REVENUE_WRONG_FIELD_LINE}
ordersCol = Col("订单量", datarevenue.rows.orders, "number")`,
].join("\n");

/** 营收模板 A：企业营收 BI 大屏（KPI + 趋势 + 业务线对比 + 地区占比 + 明细表）。 */
const REVENUE_DASHBOARD = [
  rootLine(["header", "filters", "kpiRow", "lineCard", "barPieRow", "tableCard"]),
  REVENUE_UNAUTHORIZED_DATA_LAYER,
  headerLine("企业营收 BI", "tool list_revenue"),
  REVENUE_SHARED_FILTERS,
  REVENUE_KPI,
  REVENUE_TREND,
  REVENUE_BAR_PIE,
  REVENUE_TABLE,
].join("\n");

/** 营收模板 B：图表聚焦（KPI + 趋势 + 业务线对比 + 地区占比 + 汇总明细表 —— 与工单图表变体同构）。 */
const REVENUE_CHART = [
  rootLine(["header", "filters", "kpiRow", "lineCard", "barPieRow", "tableCard"]),
  REVENUE_UNAUTHORIZED_DATA_LAYER,
  headerLine("企业营收图表", "tool list_revenue"),
  REVENUE_SHARED_FILTERS,
  REVENUE_KPI,
  REVENUE_TREND,
  REVENUE_BAR_PIE,
  REVENUE_TABLE,
].join("\n");

/** 营收模板 C：纯表格（轻量变体）。 */
const REVENUE_TABLE_ONLY = [
  rootLine(["header", "filters", "kpiRow", "tableCard"]),
  REVENUE_UNAUTHORIZED_DATA_LAYER,
  headerLine("营收月度明细", "tool list_revenue"),
  REVENUE_SHARED_FILTERS,
  REVENUE_KPI,
  REVENUE_TABLE,
].join("\n");

/**
 * 确定性"模型输出"：按（场景 × 提示词关键词）选择模板。
 * 返回值是模拟的原始 LLM 输出（含越权数据层与错误字段），交给生成闭环处理。
 */
export function mockLLMGenerate(userPrompt: string, scenario: ScenarioId = "tickets"): string {
  const p = userPrompt.toLowerCase();
  if (scenario === "revenue") {
    if (/图表|趋势|曲线|折线|chart|line|graph/.test(p)) return REVENUE_CHART;
    if (/表格|明细|table/.test(p)) return REVENUE_TABLE_ONLY;
    return REVENUE_DASHBOARD;
  }
  if (/图表|趋势|曲线|折线|chart|line|graph/.test(p)) return CHART;
  if (/表格|table/.test(p)) return TABLE_ONLY;
  return DASHBOARD;
}
