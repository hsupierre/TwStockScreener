/** ETF 專區的分類、篩選、排序與配息整理（純函式）。 */

export interface EtfRow {
  code: string;
  name: string;
  market: string;
  close: number;
  change: number | null;
  /** % */
  changePct: number | null;
  tradeDate: string;
  /** 股數，不含零股與鉅額交易 */
  volume: number | null;
  tradeValue: number | null;
  /** 近一年每股配息（已還原分割） */
  cash12m: number;
  payments12m: number;
  /** 近一年配息 ÷ 收盤價（%） */
  dividendYield: number;
}

export const ETF_CODE_RE = /^00\d{2,3}[0-9A-Z]?$/;

export const ETF_CATEGORIES = [
  { id: "stock", label: "股票與其他" },
  { id: "active", label: "主動式" },
  { id: "bond", label: "債券" },
  { id: "leveraged", label: "槓桿、反向" },
  { id: "futures", label: "期貨" },
  { id: "balanced", label: "平衡" },
] as const;
export type EtfCategory = (typeof ETF_CATEGORIES)[number]["id"];

/** 交易所用代號最後一碼區分種類；沒有英文字母的多半是股票型，也包含 REITs 等。 */
const SUFFIX: Record<string, EtfCategory> = {
  A: "active",
  B: "bond",
  D: "bond",
  L: "leveraged",
  R: "leveraged",
  U: "futures",
  T: "balanced",
};
export const etfCategory = (code: string): EtfCategory => SUFFIX[code.slice(-1)] ?? "stock";
export const etfCategoryLabel = (code: string): string =>
  ETF_CATEGORIES.find((c) => c.id === etfCategory(code))!.label;

export const ETF_SORT_KEYS = [
  "code",
  "close",
  "changePct",
  "dividendYield",
  "cash12m",
  "payments12m",
  "volume",
  "tradeValue",
] as const;
export type EtfSortKey = (typeof ETF_SORT_KEYS)[number];
export interface EtfSort {
  key: EtfSortKey;
  desc: boolean;
}
export const DEFAULT_ETF_SORT: EtfSort = { key: "tradeValue", desc: true };

export function filterEtfs(rows: readonly EtfRow[], q: string, category: EtfCategory | null): EtfRow[] {
  const text = q.trim().toUpperCase();
  return rows.filter(
    (r) =>
      (!category || etfCategory(r.code) === category) &&
      (!text || r.code.startsWith(text) || r.name.toUpperCase().includes(text)),
  );
}

/** 沒有值的排最後；同值依代號。 */
export function sortEtfs(rows: readonly EtfRow[], { key, desc }: EtfSort): EtfRow[] {
  const dir = desc ? -1 : 1;
  return [...rows].sort((a, b) => {
    const x = a[key];
    const y = b[key];
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    const order = typeof x === "string" ? x.localeCompare(y as string) : x - (y as number);
    return order * dir || a.code.localeCompare(b.code);
  });
}

export interface Distribution {
  /** 除息日 */
  date: string;
  /** 當時實際配發的每股金額 */
  cash: number;
  prevClose: number | null;
}

export interface EtfSplit {
  date: string;
  /** 1 股變成幾股 */
  ratio: number;
}

export interface DistributionYear {
  year: number;
  /** 已還原分割 */
  cash: number;
  payments: number;
}

/** 依除息年度合計；分割前的配息換算成目前的每股金額，各年度才能比較。由新到舊。 */
export function distributionYears(
  rows: readonly Distribution[],
  splits: readonly EtfSplit[],
): DistributionYear[] {
  const years = new Map<number, DistributionYear>();
  for (const r of rows) {
    const ratio = splits.filter((s) => s.date > r.date).reduce((acc, s) => acc * s.ratio, 1);
    const year = Number(r.date.slice(0, 4));
    const y = years.get(year) ?? { year, cash: 0, payments: 0 };
    y.cash += r.cash / ratio;
    y.payments += 1;
    years.set(year, y);
  }
  return [...years.values()]
    .map((y) => ({ ...y, cash: Math.round(y.cash * 1e4) / 1e4 }))
    .sort((a, b) => b.year - a.year);
}

/** 例如 1 拆 4、6 合 1 */
export function splitLabel(ratio: number): string {
  return ratio >= 1 ? `1 拆 ${Number(ratio.toFixed(2))}` : `${Number((1 / ratio).toFixed(2))} 合 1`;
}
