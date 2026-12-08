import type { Route } from "next";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import type { RankingDef } from "@/lib/rankings";
import { formatMetric, trendClass } from "@/lib/screener/display";
import { METRIC_BY_KEY } from "@/lib/screener/metrics";
import { MARKET_LABELS, type Market, type ScreenerRow } from "@/lib/screener/types";
import { cn } from "@/lib/utils";

/**
 * 排行表格（伺服器元件）：直接輸出在 HTML 裡，搜尋引擎看得到完整名單。
 * 第一個數值欄是排行依據的指標，加粗顯示。
 */
export function RankingTable({ def, rows }: { def: RankingDef; rows: readonly ScreenerRow[] }) {
  const columns = [def.metric, ...def.columns];
  return (
    <div className="overflow-x-auto rounded-md border">
      <table className="tabular w-full min-w-max border-separate border-spacing-0 text-sm">
        <caption className="sr-only">
          {def.title}，前 {rows.length} 名
        </caption>
        <thead className="bg-muted/60">
          <tr>
            <th scope="col" className="border-b px-3 py-2 text-right font-medium">
              排名
            </th>
            <th scope="col" className="border-b px-3 py-2 text-left font-medium">
              股票
            </th>
            <th scope="col" className="hidden border-b px-3 py-2 text-left font-medium md:table-cell">
              產業
            </th>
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
          {rows.map((row, rank) => (
            <tr key={row.code} className="hover:bg-muted/40">
              <td className="border-b px-3 py-2 text-right text-muted-foreground">{rank + 1}</td>
              <th scope="row" className="border-b px-3 py-2 text-left font-normal whitespace-nowrap">
                <Link href={`/stocks/${row.code}` as Route} className="hover:underline">
                  <span className="font-mono text-xs text-muted-foreground">{row.code}</span>
                  <span className="ml-2 font-medium">{row.name}</span>
                </Link>
                {row.market === "tpex" && (
                  <Badge variant="outline" className="ml-2 px-1 py-0 text-[10px]">
                    {MARKET_LABELS[row.market as Market]}
                  </Badge>
                )}
              </th>
              <td className="hidden border-b px-3 py-2 whitespace-nowrap text-muted-foreground md:table-cell">
                {row.industry ?? "—"}
              </td>
              {columns.map((key, i) => {
                const metric = METRIC_BY_KEY[key];
                return (
                  <td
                    key={key}
                    className={cn(
                      "border-b px-3 py-2 text-right whitespace-nowrap",
                      trendClass(metric, row[key]),
                      i === 0 && "font-semibold",
                    )}
                  >
                    {formatMetric(metric, row[key])}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
