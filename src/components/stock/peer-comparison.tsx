import Link from "next/link";

import { StockTable } from "@/components/stock-table";
import { INDUSTRY_COLUMNS, industryHref, type PeerComparison as Comparison } from "@/lib/industries";
import { formatMetric, trendClass } from "@/lib/screener/display";
import { METRIC_BY_KEY } from "@/lib/screener/metrics";
import { cn } from "@/lib/utils";

/** 個股在產業中的排名，以及市值相近的同業（連到各個股頁）。 */
export function PeerComparison({
  code,
  industry,
  comparison,
}: {
  code: string;
  industry: string;
  comparison: Comparison;
}) {
  const href = industryHref(industry);
  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {comparison.ranks.map((r) => {
          const metric = METRIC_BY_KEY[r.metric];
          return (
            <div key={r.metric} className="rounded-lg border p-3" title={metric.description}>
              <dt className="text-xs text-muted-foreground">
                {metric.label}（{r.desc ? "高到低" : "低到高"}）
              </dt>
              <dd className="tabular text-lg font-semibold">
                {r.rank === null ? (
                  "—"
                ) : (
                  <>
                    第 {r.rank} 名
                    <span className="ml-1 text-xs font-normal text-muted-foreground">／{r.total}</span>
                  </>
                )}
              </dd>
              <dd className="tabular mt-1 text-xs text-muted-foreground">
                <span className={cn("text-foreground", trendClass(metric, r.value))}>
                  {formatMetric(metric, r.value)}
                </span>
                ・中位數 {formatMetric(metric, r.median)}
              </dd>
            </div>
          );
        })}
      </dl>
      <StockTable
        caption={`${industry}市值相近的同業`}
        columns={INDUSTRY_COLUMNS}
        rows={comparison.neighbors.map((n) => n.stock)}
        positions={comparison.neighbors.map((n) => n.position)}
        currentCode={code}
      />
      {href && (
        <Link
          href={href}
          className="self-start text-sm text-muted-foreground underline hover:text-foreground"
        >
          看{industry}所有股票
        </Link>
      )}
    </div>
  );
}
