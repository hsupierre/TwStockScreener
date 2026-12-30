import { csvDate, csvText } from "@/lib/csv";

import { METRIC_BY_KEY, type MetricKey } from "./metrics";
import { MARKET_LABELS, type Market, type ScreenerRow } from "./types";

/** 匯出 CSV：保留原始數值（不加千分位、不換算單位），方便在 Excel 進一步分析。 */
export function toCsv(rows: readonly ScreenerRow[], columns: readonly MetricKey[]): string {
  return csvText([
    ["代號", "名稱", "市場", "產業", ...columns.map((k) => METRIC_BY_KEY[k].label)],
    ...rows.map((r) => [
      r.code,
      r.name,
      MARKET_LABELS[r.market as Market] ?? r.market,
      r.industry,
      ...columns.map((k) => r[k]),
    ]),
  ]);
}

export const csvFilename = (date?: Date): string => `台股選股_${csvDate(date)}.csv`;
