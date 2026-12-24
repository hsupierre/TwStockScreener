import type { Route } from "next";

import type { MetricKey } from "@/lib/screener/metrics";
import type { StockRow } from "@/lib/screener/types";

/**
 * 產業頁與個股頁的同業比較。
 * 產業名稱來自 ETL 的固定對照表（etl/tw_etl/industry.py），這裡為每個名稱指定網址；
 * 新增產業時兩邊要一起改，industries.test.ts 會檢查有沒有遺漏。
 */
export const INDUSTRY_SLUGS: Record<string, string> = {
  水泥工業: "cement",
  食品工業: "food",
  塑膠工業: "plastics",
  紡織纖維: "textiles",
  電機機械: "electric-machinery",
  電器電纜: "electrical-cable",
  玻璃陶瓷: "glass-ceramics",
  造紙工業: "paper",
  鋼鐵工業: "steel",
  橡膠工業: "rubber",
  汽車工業: "automobile",
  建材營造業: "construction",
  航運業: "shipping",
  觀光餐旅: "tourism-hospitality",
  金融保險業: "finance-insurance",
  貿易百貨業: "trading-retail",
  綜合: "conglomerate",
  其他業: "others",
  化學工業: "chemical",
  生技醫療業: "biotech-medical",
  油電燃氣業: "oil-gas-electricity",
  半導體業: "semiconductor",
  電腦及週邊設備業: "computer-peripherals",
  光電業: "optoelectronics",
  通信網路業: "communications-internet",
  電子零組件業: "electronic-components",
  電子通路業: "electronics-distribution",
  資訊服務業: "information-services",
  其他電子業: "other-electronics",
  文化創意業: "cultural-creative",
  農業科技業: "agricultural-technology",
  電子商務: "e-commerce",
  綠能環保: "green-energy",
  數位雲端: "digital-cloud",
  運動休閒: "sports-leisure",
  居家生活: "home-living",
  管理股票: "managed-stocks",
  存託憑證: "depositary-receipts",
};

const NAME_BY_SLUG = new Map(Object.entries(INDUSTRY_SLUGS).map(([name, slug]) => [slug, name]));

export function industryName(slug: string): string | null {
  return NAME_BY_SLUG.get(slug) ?? null;
}

/** 產業頁網址；沒有產業或不在對照表時回傳 null（不顯示連結）。 */
export function industryHref(name: string | null): Route | null {
  const slug = name ? INDUSTRY_SLUGS[name] : undefined;
  return slug ? (`/industries/${slug}` as Route) : null;
}

/** 產業頁表格與同業比較用到的指標；lib/data/industry.ts 只查這些欄位。 */
export const INDUSTRY_COLUMNS = [
  "market_cap",
  "close",
  "change_pct",
  "pe",
  "pb",
  "dividend_yield",
  "roe_ttm",
  "revenue_yoy",
] as const satisfies readonly MetricKey[];

export type IndustryColumn = (typeof INDUSTRY_COLUMNS)[number];
export type IndustryStock = Pick<StockRow, "code" | "name" | "market" | IndustryColumn>;

/** 中位數；忽略沒有資料的值。用中位數而不是平均，才不會被少數極端值（例如本益比上千倍）拉走。 */
export function median(values: readonly (number | null)[]): number | null {
  const sorted = values.filter((v): v is number => v !== null).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** 依市值由大到小；沒有市值的排最後，相同時依代號。 */
export function byMarketCap<T extends Pick<StockRow, "code" | "market_cap">>(rows: readonly T[]): T[] {
  return [...rows].sort(
    (a, b) => (b.market_cap ?? -1) - (a.market_cap ?? -1) || a.code.localeCompare(b.code),
  );
}

/** 產業總覽與比較表顯示的中位數指標。 */
export const MEDIAN_METRICS = ["pe", "pb", "dividend_yield", "roe_ttm", "revenue_yoy"] as const;

export function industryMedians(rows: readonly IndustryStock[]) {
  return Object.fromEntries(MEDIAN_METRICS.map((k) => [k, median(rows.map((r) => r[k]))])) as Record<
    (typeof MEDIAN_METRICS)[number],
    number | null
  >;
}

export interface PeerRank {
  metric: IndustryColumn;
  value: number | null;
  median: number | null;
  /** 名次（同值同名次）；這檔股票沒有資料時為 null */
  rank: number | null;
  /** 同業中有資料的檔數 */
  total: number;
  /** 由大到小排名；本益比與股價淨值比是由小到大 */
  desc: boolean;
}

const RANKED: { metric: IndustryColumn; desc: boolean }[] = [
  { metric: "market_cap", desc: true },
  { metric: "pe", desc: false },
  { metric: "pb", desc: false },
  { metric: "dividend_yield", desc: true },
  { metric: "roe_ttm", desc: true },
  { metric: "revenue_yoy", desc: true },
];

/** 市值相近的同業，每邊各取幾檔。 */
const NEIGHBORS = 3;

export interface PeerComparison {
  ranks: PeerRank[];
  /** 市值相近的同業（含自己），依市值由大到小 */
  neighbors: { stock: IndustryStock; position: number }[];
}

/**
 * 個股在產業中的排名，以及市值相近的同業。
 * 取「相近」而不是「前幾大」：規模接近才好比較，每檔股票也都會被幾個同業連結到。
 * 不在名單內或沒有其他同業時回傳 null。
 */
export function comparePeers(rows: readonly IndustryStock[], code: string): PeerComparison | null {
  const sorted = byMarketCap(rows);
  const index = sorted.findIndex((r) => r.code === code);
  if (index < 0 || sorted.length < 2) return null;
  const self = sorted[index]!;

  const ranks = RANKED.map(({ metric, desc }) => {
    const values = sorted.map((r) => r[metric]).filter((v): v is number => v !== null);
    const value = self[metric];
    return {
      metric,
      desc,
      value,
      median: median(values),
      rank: value === null ? null : values.filter((v) => (desc ? v > value : v < value)).length + 1,
      total: values.length,
    };
  });

  const size = NEIGHBORS * 2 + 1;
  const start = Math.max(0, Math.min(index - NEIGHBORS, sorted.length - size));
  return {
    ranks,
    neighbors: sorted.slice(start, start + size).map((stock, i) => ({ stock, position: start + i + 1 })),
  };
}
