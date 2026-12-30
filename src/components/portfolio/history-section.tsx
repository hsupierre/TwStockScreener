"use client";

import dynamic from "next/dynamic";
import { type ReactNode, useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { formatPercent } from "@/lib/format";
import type { PortfolioData } from "@/lib/member/portfolio";
import { fetchHistorySource, type HistorySource } from "@/lib/member/portfolio-history";
import {
  availableRanges,
  buildHistory,
  HISTORY_RANGES,
  type HistoryRange,
  sliceHistory,
} from "@/lib/portfolio/history";
import { cn } from "@/lib/utils";

import type { HistoryMode } from "./history-charts";
import { TableSection } from "./parts";

const Placeholder = () => <div className="h-80 w-full animate-pulse rounded-md bg-muted" aria-hidden />;
const HistoryChart = dynamic(() => import("./history-charts").then((m) => m.HistoryChart), {
  ssr: false,
  loading: Placeholder,
});

/** 結果連同對應的請求一起保存；股票或起始日改變時自然就是「讀取中」。 */
type Result = { key: string; source: HistorySource | null };

function useHistorySource(codes: string, since: string) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const key = `${codes}:${since}:${attempt}`;
  useEffect(() => {
    let cancelled = false;
    fetchHistorySource(codes.split(","), since).then(
      (source) => !cancelled && setResult({ key, source }),
      () => !cancelled && setResult({ key, source: null }),
    );
    return () => {
      cancelled = true;
    };
  }, [codes, since, key]);
  return {
    status: result?.key !== key ? "loading" : result.source ? "ready" : "error",
    source: result?.key === key ? result.source : null,
    retry: () => setAttempt((n) => n + 1),
  } as const;
}

const MODES: { id: HistoryMode; label: string }[] = [
  { id: "return", label: "報酬率" },
  { id: "value", label: "市值" },
];

/** 資產走勢：報酬率和大盤比較，或市值與成本。至少要有一筆交易。 */
export function HistorySection({ data, pending }: { data: PortfolioData; pending: number }) {
  const { transactions, dividends, quotes } = data;
  const codes = useMemo(() => [...new Set(transactions.map((t) => t.code))].sort().join(","), [transactions]);
  const since = useMemo(
    () => transactions.reduce((min, t) => (t.trade_date < min ? t.trade_date : min), "9999"),
    [transactions],
  );
  const { status, source, retry } = useHistorySource(codes, since);
  const [mode, setMode] = useState<HistoryMode>("return");
  const [selected, setRange] = useState<HistoryRange>("all");

  const history = useMemo(
    () => source && buildHistory(transactions, dividends, source.series, source.benchmark),
    [source, transactions, dividends],
  );
  const ranges = useMemo(() => availableRanges(history?.points ?? []), [history]);
  // 刪除舊交易後，原本選的期間可能已經不適用
  const range = ranges.includes(selected) ? selected : "all";
  const points = useMemo(() => sliceHistory(history?.points ?? [], range), [history, range]);

  return (
    <TableSection
      id="history"
      title="資產走勢"
      extra={
        points.length > 1 && (
          <span className="tabular text-xs text-muted-foreground">
            {points[0]!.date} ～ {points.at(-1)!.date}
          </span>
        )
      }
    >
      {status === "loading" && <Placeholder />}
      {status === "error" && (
        <div className="flex flex-col items-center gap-3 rounded-md border px-4 py-8" role="alert">
          <p className="text-sm">走勢圖讀取失敗</p>
          <Button variant="outline" size="sm" onClick={retry}>
            重試
          </Button>
        </div>
      )}
      {status === "ready" && points.length < 2 && (
        <p className="rounded-md border px-4 py-8 text-center text-sm text-muted-foreground">
          資料還不夠，持有滿兩個交易日後就會顯示走勢圖。
        </p>
      )}
      {points.length > 1 && (
        <>
          <div className="flex flex-wrap justify-between gap-2">
            <Choices label="顯示內容">
              {MODES.map((m) => (
                <Choice key={m.id} active={mode === m.id} onClick={() => setMode(m.id)}>
                  {m.label}
                </Choice>
              ))}
            </Choices>
            {ranges.length > 1 && (
              <Choices label="期間">
                {HISTORY_RANGES.filter((r) => ranges.includes(r.id)).map((r) => (
                  <Choice key={r.id} active={range === r.id} onClick={() => setRange(r.id)}>
                    {r.label}
                  </Choice>
                ))}
              </Choices>
            )}
          </div>
          {mode === "return" && <Comparison points={points} />}
          <HistoryChart data={points} mode={mode} />
          <div className="flex flex-col gap-1 text-xs text-muted-foreground">
            {mode === "return" ? (
              <p>
                報酬率用時間加權計算，加碼或賣出不會影響，所以會和上方以成本計算的報酬率不同。大盤是含股利的加權報酬指數，不含交易費用。
              </p>
            ) : (
              <p>市值是每天收盤的持股總值，成本含買進手續費；買進時兩條線會一起上升。</p>
            )}
            {mode === "return" && pending > 0 && (
              <p>還有 {pending} 筆待確認股利沒有計入，入帳後報酬率才完整。</p>
            )}
            {history!.excluded.length > 0 && (
              <p>
                沒有歷史收盤價，未計入走勢：
                {history!.excluded.map((c) => quotes[c]?.name ?? c).join("、")}
              </p>
            )}
          </div>
        </>
      )}
    </TableSection>
  );
}

function Choices({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex gap-1">
      {children}
    </div>
  );
}

function Choice({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button size="sm" variant={active ? "default" : "outline"} aria-pressed={active} onClick={onClick}>
      {children}
    </Button>
  );
}

function Comparison({ points }: { points: ReturnType<typeof sliceHistory> }) {
  const mine = points.at(-1)!.portfolioPct;
  const market = points.findLast((p) => p.benchmarkPct !== null)?.benchmarkPct ?? null;
  const gap = market === null ? null : mine - market;
  const items = [
    { label: "我的持倉", value: formatPercent(mine, 2, { signed: true }), tone: mine },
    { label: "大盤（含股利）", value: formatPercent(market, 2, { signed: true }), tone: market },
    {
      label: "差距",
      value: gap === null ? "—" : `${formatPercent(gap, 2, { signed: true }).replace("%", "")} 個百分點`,
      tone: gap,
    },
  ];
  return (
    <dl className="flex flex-wrap gap-x-6 gap-y-2" aria-label="期間報酬率">
      {items.map((i) => (
        <div key={i.label}>
          <dt className="text-xs text-muted-foreground">{i.label}</dt>
          <dd className={cn("tabular font-semibold", i.tone && (i.tone > 0 ? "text-up" : "text-down"))}>
            {i.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
