import { formatNumber, formatPercent, formatTwd } from "@/lib/format";
import type { MarketIndex } from "@/lib/market-index";
import { cn } from "@/lib/utils";

import { Sparkline } from "./sparkline";

/** 首頁的加權指數與櫃買指數（收盤資料）。 */
export function MarketIndices({ indices }: { indices: readonly MarketIndex[] }) {
  if (indices.length === 0) return null;
  const dates = [...new Set(indices.map((i) => i.date))];
  return (
    <section aria-labelledby="indices-heading">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="indices-heading" className="text-sm font-medium">
          大盤指數
        </h2>
        {dates.length === 1 && <p className="tabular text-xs text-muted-foreground">{dates[0]} 收盤</p>}
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
        {indices.map((index) => (
          <IndexCard key={index.name} index={index} showDate={dates.length > 1} />
        ))}
      </div>
    </section>
  );
}

function IndexCard({ index, showDate }: { index: MarketIndex; showDate: boolean }) {
  const { name, date, close, change, changePct, turnover, history } = index;
  const color = !change ? "text-muted-foreground" : change > 0 ? "text-up" : "text-down";
  const arrow = !change ? "" : change > 0 ? "▲" : "▼";
  return (
    <article aria-label={name} className="rounded-lg border p-4">
      <div className="flex items-baseline justify-between gap-2 text-sm text-muted-foreground">
        <h3>{name}</h3>
        <p className="tabular text-xs">
          {showDate && `${date} 收盤　`}成交 {formatTwd(turnover, 0)}
        </p>
      </div>
      <p className="mt-1 flex flex-wrap items-baseline gap-x-3">
        <span className="tabular text-2xl font-semibold">{formatNumber(close)}</span>
        {change !== null && (
          <span className={cn("tabular text-sm font-medium", color)}>
            {arrow}
            {formatNumber(Math.abs(change))}（{formatPercent(changePct, 2, { signed: true })}）
          </span>
        )}
      </p>
      <Sparkline name={name} points={history} />
    </article>
  );
}
