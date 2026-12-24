import type { Route } from "next";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { formatMetric, trendClass } from "@/lib/screener/display";
import { METRIC_BY_KEY, type MetricKey } from "@/lib/screener/metrics";
import { MARKET_LABELS, type Market, type StockRow } from "@/lib/screener/types";
import { cn } from "@/lib/utils";

type Row<K extends MetricKey> = Pick<StockRow, "code" | "name" | "market" | K> & { industry?: string | null };

/**
 * 有名次的股票表格（排行榜、產業頁、同業比較共用）。
 * 伺服器元件：直接輸出在 HTML 裡，搜尋引擎看得到完整名單與個股連結。
 */
export function StockTable<K extends MetricKey>({
  caption,
  columns,
  rows,
  showIndustry = false,
  positions,
  currentCode,
}: {
  caption: string;
  /** 第一欄是排序依據的指標，加粗顯示 */
  columns: readonly K[];
  rows: readonly Row<K>[];
  showIndustry?: boolean;
  /** 每一列的名次；未提供時從 1 開始 */
  positions?: readonly number[];
  /** 標示目前正在看的股票（同業比較） */
  currentCode?: string;
}) {
  return (
    <div className="overflow-x-auto rounded-md border">
      <table className="tabular w-full min-w-max border-separate border-spacing-0 text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-muted/60">
          <tr>
            <th scope="col" className="border-b px-3 py-2 text-right font-medium">
              排名
            </th>
            <th scope="col" className="border-b px-3 py-2 text-left font-medium">
              股票
            </th>
            {showIndustry && (
              <th scope="col" className="hidden border-b px-3 py-2 text-left font-medium md:table-cell">
                產業
              </th>
            )}
            {columns.map((key, i) => (
              <th
                key={key}
                scope="col"
                title={METRIC_BY_KEY[key].description}
                className={cn(
                  "border-b px-3 py-2 text-right whitespace-nowrap",
                  i === 0 ? "font-semibold" : "font-medium",
                )}
              >
                {METRIC_BY_KEY[key].label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => {
            const current = row.code === currentCode;
            const label = (
              <>
                <span className="font-mono text-xs text-muted-foreground">{row.code}</span>
                <span className={cn("ml-2", current ? "font-bold" : "font-medium")}>{row.name}</span>
              </>
            );
            return (
              <tr
                key={row.code}
                aria-current={current ? "true" : undefined}
                className={current ? "bg-muted" : "hover:bg-muted/40"}
              >
                <td className="border-b px-3 py-2 text-right text-muted-foreground">
                  {positions?.[i] ?? i + 1}
                </td>
                <th scope="row" className="border-b px-3 py-2 text-left font-normal whitespace-nowrap">
                  {current ? (
                    label
                  ) : (
                    <Link href={`/stocks/${row.code}` as Route} className="hover:underline">
                      {label}
                    </Link>
                  )}
                  {row.market === "tpex" && (
                    <Badge variant="outline" className="ml-2 px-1 py-0 text-[10px]">
                      {MARKET_LABELS[row.market as Market]}
                    </Badge>
                  )}
                </th>
                {showIndustry && (
                  <td className="hidden border-b px-3 py-2 whitespace-nowrap text-muted-foreground md:table-cell">
                    {row.industry ?? "—"}
                  </td>
                )}
                {columns.map((key, j) => {
                  const metric = METRIC_BY_KEY[key];
                  const value = row[key] as number | null;
                  return (
                    <td
                      key={key}
                      className={cn(
                        "border-b px-3 py-2 text-right whitespace-nowrap",
                        trendClass(metric, value),
                        j === 0 && "font-semibold",
                      )}
                    >
                      {formatMetric(metric, value)}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
