import { applyFilters, EMPTY_FILTERS, type Ranges } from "@/lib/screener/filters";
import type { MetricKey } from "@/lib/screener/metrics";
import { columnsToState, rangesToState, screenerHref } from "@/lib/screener/search-params";
import type { ScreenerRow } from "@/lib/screener/types";

/**
 * 排行榜：每個排行是一組選股條件＋排序，取前 RANKING_SIZE 名。
 * 條件與選股器共用（applyFilters），頁面上的「在選股器中調整」會帶入完全相同的條件。
 * 門檻只是為了排除流動性太低、基期太小的極端值，不構成投資建議。
 */

export const RANKING_SIZE = 50;

export type RankingGroup = "dividend" | "valuation" | "growth" | "quality" | "trading";

export const RANKING_GROUPS: { id: RankingGroup; label: string }[] = [
  { id: "dividend", label: "股利" },
  { id: "valuation", label: "估值" },
  { id: "growth", label: "成長" },
  { id: "quality", label: "獲利與規模" },
  { id: "trading", label: "今日行情" },
];

export interface RankingDef {
  slug: string;
  group: RankingGroup;
  /** 短名稱（卡片、導覽） */
  name: string;
  /** 頁面標題（h1、<title>），寫成一般人會搜尋的說法 */
  title: string;
  /** 一句話說明排行方式與門檻 */
  description: string;
  metric: MetricKey;
  desc: boolean;
  ranges: Ranges;
  /** 表格中主要指標以外的欄位 */
  columns: MetricKey[];
}

const LIQUID: Ranges = { market_cap: { min: 50, max: null } }; // 市值 50 億以上

export const RANKINGS: readonly RankingDef[] = [
  {
    slug: "high-dividend-yield",
    group: "dividend",
    name: "高殖利率",
    title: "台股高殖利率股票排行",
    description:
      "依現金殖利率由高到低；只列市值 50 億以上、連續配息 3 年以上的公司。殖利率超過 30% 的多半是交易所資料異常或一次性退還股款，不列入。",
    metric: "dividend_yield",
    desc: true,
    // 「連續配息年數」不做成排行：股利資料只回補 10 年，過半數公司並列 10 年（2026-12 實測 558／941）
    ranges: {
      ...LIQUID,
      dividend_yield: { min: 0.01, max: 30 },
      dividend_streak_years: { min: 3, max: null },
    },
    columns: ["close", "cash_dividend_latest", "cash_dividend_avg_5y", "dividend_streak_years", "pe"],
  },
  {
    slug: "low-pe",
    group: "valuation",
    name: "低本益比",
    title: "台股低本益比股票排行",
    description: "依本益比由低到高；只列有獲利、市值 50 億以上的公司（虧損公司沒有本益比）。",
    metric: "pe",
    desc: false,
    ranges: { ...LIQUID, pe: { min: 0.01, max: null } },
    columns: ["close", "eps_ttm", "pb", "roe_ttm", "dividend_yield"],
  },
  {
    slug: "low-pb",
    group: "valuation",
    name: "低股價淨值比",
    title: "台股低股價淨值比排行",
    description: "依股價淨值比由低到高；只列市值 50 億以上、近四季有獲利的公司。",
    metric: "pb",
    desc: false,
    ranges: { ...LIQUID, pb: { min: 0.01, max: null }, eps_ttm: { min: 0, max: null } },
    columns: ["close", "pe", "roe_ttm", "dividend_yield", "debt_ratio"],
  },
  {
    slug: "revenue-growth",
    group: "growth",
    name: "月營收年增",
    title: "台股月營收年增率排行",
    description:
      "依最新一期月營收年增率由高到低；只列市值 50 億以上的公司。年增率超過 500% 的多半是去年同月營收極低（例如建案完工才認列），不列入。",
    metric: "revenue_yoy",
    desc: true,
    ranges: { ...LIQUID, revenue_yoy: { min: null, max: 500 } },
    columns: ["close", "revenue_mom", "revenue_yoy_3m", "revenue_cum_yoy", "revenue_growth_months"],
  },
  {
    slug: "revenue-growth-streak",
    group: "growth",
    name: "營收連續成長",
    title: "台股月營收連續年增月數排行",
    description:
      "依月營收連續比去年同月成長的月數由多到少，月數相同時依市值排序；只列市值 50 億以上的公司。月營收資料涵蓋最近約 3 年，37 個月為上限。",
    metric: "revenue_growth_months",
    desc: true,
    ranges: { ...LIQUID, revenue_growth_months: { min: 1, max: null } },
    columns: ["close", "revenue_yoy", "revenue_yoy_3m", "revenue_cum_yoy", "eps_yoy"],
  },
  {
    slug: "eps-growth",
    group: "growth",
    name: "EPS 成長",
    title: "台股單季 EPS 年增率排行",
    description:
      "依最新一季 EPS 年增率由高到低；只列近四季有獲利、市值 50 億以上的公司。年增率超過 500% 的多半是去年同季 EPS 接近 0，不列入。",
    metric: "eps_yoy",
    desc: true,
    ranges: { ...LIQUID, eps_ttm: { min: 0.01, max: null }, eps_yoy: { min: null, max: 500 } },
    columns: ["close", "eps_ttm", "eps_growth_quarters", "pe", "revenue_yoy"],
  },
  {
    slug: "high-roe",
    group: "quality",
    name: "高 ROE",
    title: "台股 ROE 股東權益報酬率排行",
    description: "依近四季 ROE 由高到低；只列市值 50 億以上的公司。",
    metric: "roe_ttm",
    desc: true,
    ranges: LIQUID,
    columns: ["close", "roa_ttm", "gross_margin", "net_margin", "debt_ratio"],
  },
  {
    slug: "market-cap",
    group: "quality",
    name: "市值",
    title: "台股市值排行",
    description: "依最近交易日的市值（收盤價 × 已發行普通股數）由大到小。",
    metric: "market_cap",
    desc: true,
    ranges: {},
    columns: ["close", "change_pct", "pe", "dividend_yield", "roe_ttm"],
  },
  {
    slug: "top-gainers",
    group: "trading",
    name: "漲幅",
    title: "台股今日漲幅排行",
    description: "依最近交易日的漲跌幅由高到低；只列成交量 500 張以上的股票。",
    metric: "change_pct",
    desc: true,
    ranges: { change_pct: { min: 0.01, max: null }, volume: { min: 500, max: null } },
    columns: ["close", "volume", "trade_value", "avg_volume_20d", "market_cap"],
  },
  {
    slug: "top-losers",
    group: "trading",
    name: "跌幅",
    title: "台股今日跌幅排行",
    description: "依最近交易日的漲跌幅由低到高；只列成交量 500 張以上的股票。",
    metric: "change_pct",
    desc: false,
    ranges: { change_pct: { min: null, max: -0.01 }, volume: { min: 500, max: null } },
    columns: ["close", "volume", "trade_value", "avg_volume_20d", "market_cap"],
  },
  {
    slug: "volume",
    group: "trading",
    name: "成交量",
    title: "台股今日成交量排行",
    description: "依最近交易日的成交量（張，不含零股與鉅額交易）由多到少。",
    metric: "volume",
    desc: true,
    ranges: { volume: { min: 1, max: null } },
    columns: ["close", "change_pct", "trade_value", "avg_volume_20d", "market_cap"],
  },
];

export const RANKING_BY_SLUG: Record<string, RankingDef> = Object.fromEntries(
  RANKINGS.map((r) => [r.slug, r]),
);

/**
 * 依條件篩選、依主要指標排序（相同時依市值由大到小，再依代號），取前 limit 名。
 * 主要指標沒有資料的股票一律排除。
 */
export function buildRanking<T extends ScreenerRow>(
  rows: readonly T[],
  def: RankingDef,
  limit = RANKING_SIZE,
): T[] {
  const dir = def.desc ? -1 : 1;
  return applyFilters(rows, { ...EMPTY_FILTERS, ranges: def.ranges })
    .filter((r) => r[def.metric] !== null)
    .sort(
      (a, b) =>
        (a[def.metric]! - b[def.metric]!) * dir ||
        (b.market_cap ?? 0) - (a.market_cap ?? 0) ||
        a.code.localeCompare(b.code),
    )
    .slice(0, limit);
}

/** 在選股器中打開同樣的條件、排序與欄位。 */
export function rankingScreenerHref(def: RankingDef): string {
  return screenerHref(
    { s: { key: def.metric, desc: def.desc }, cols: columnsToState([def.metric, ...def.columns]) },
    rangesToState(def.ranges),
  );
}
