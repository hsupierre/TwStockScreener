"use client";

import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { WatchStar } from "@/components/member/watch-button";
import { EMPTY, formatNumber, formatPercent, formatYi } from "@/lib/format";
import { type EtfRow, type EtfSort, type EtfSortKey, etfCategoryLabel } from "@/lib/etf";
import { cn } from "@/lib/utils";

const trend = (v: number | null) => (!v ? "" : v > 0 ? "text-up" : "text-down");

const COLUMNS: {
  key: EtfSortKey;
  label: string;
  title?: string;
  render: (r: EtfRow) => string;
  cls?: (r: EtfRow) => string;
}[] = [
  { key: "close", label: "收盤", render: (r) => formatNumber(r.close) },
  {
    key: "changePct",
    label: "漲跌幅",
    render: (r) => formatPercent(r.changePct, 2, { signed: true }),
    cls: (r) => trend(r.changePct),
  },
  {
    key: "dividendYield",
    label: "近一年殖利率",
    title: "近一年每股配息 ÷ 收盤價",
    render: (r) => (r.cash12m ? formatPercent(r.dividendYield) : EMPTY),
  },
  {
    key: "cash12m",
    label: "近一年配息（元）",
    title: "依除息日計算；分割前的配息已換算成目前的每股金額",
    render: (r) => (r.cash12m ? formatNumber(r.cash12m, 3) : EMPTY),
  },
  { key: "payments12m", label: "配息次數", render: (r) => (r.payments12m ? String(r.payments12m) : EMPTY) },
  {
    key: "volume",
    label: "成交量（張）",
    render: (r) => formatNumber(r.volume === null ? null : r.volume / 1000, 0),
  },
  { key: "tradeValue", label: "成交金額（億）", render: (r) => formatYi(r.tradeValue, 2) },
];

/** ETF 表格（ETF 專區、自選股共用）。沒有虛擬捲動：約 370 列，直接輸出讓搜尋引擎看得到每一檔。 */
export function EtfTable({
  rows,
  sort,
  onSort,
}: {
  rows: readonly EtfRow[];
  sort: EtfSort;
  onSort: (sort: EtfSort) => void;
}) {
  const click = (key: EtfSortKey) => onSort({ key, desc: sort.key === key ? !sort.desc : key !== "code" });
  const header = (key: EtfSortKey, label: string, className: string, title?: string) => {
    const active = sort.key === key;
    const Icon = !active ? ArrowUpDown : sort.desc ? ArrowDown : ArrowUp;
    return (
      <th
        key={key}
        scope="col"
        title={title}
        aria-sort={!active ? "none" : sort.desc ? "descending" : "ascending"}
        className={cn("border-b bg-muted px-3 py-2 font-medium whitespace-nowrap", className)}
      >
        <button
          type="button"
          onClick={() => click(key)}
          className={cn("inline-flex items-center gap-1", !active && "text-muted-foreground")}
        >
          {label}
          <Icon className="size-3.5" aria-hidden />
        </button>
      </th>
    );
  };

  return (
    // relative：讓絕對定位的內容留在捲動範圍內，手機版整頁才不會被撐寬
    <div className="relative overflow-x-auto rounded-md border">
      <table
        className="tabular w-full min-w-max border-separate border-spacing-0 text-sm"
        aria-label="ETF 列表"
      >
        <thead>
          <tr>
            {header("code", "ETF", "sticky left-0 z-10 text-left")}
            <th
              scope="col"
              className="border-b bg-muted px-3 py-2 text-left font-medium text-muted-foreground"
            >
              類型
            </th>
            {COLUMNS.map((c) => header(c.key, c.label, "text-right", c.title))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.code} className="group">
              <th
                scope="row"
                className="sticky left-0 z-10 max-w-52 truncate border-b bg-background px-3 py-2 text-left font-normal whitespace-nowrap sm:max-w-none"
              >
                <WatchStar code={r.code} name={r.name} />
                <Link href={`/etfs/${r.code}` as Route} className="hover:underline" prefetch={false}>
                  <span className="font-mono text-xs text-muted-foreground">{r.code}</span>
                  <span className="ml-2 font-medium">{r.name}</span>
                </Link>
              </th>
              <td className="border-b px-3 py-2 whitespace-nowrap text-muted-foreground group-hover:bg-muted/40">
                {etfCategoryLabel(r.code)}
              </td>
              {COLUMNS.map((c) => (
                <td
                  key={c.key}
                  className={cn(
                    "border-b px-3 py-2 text-right whitespace-nowrap group-hover:bg-muted/40",
                    c.cls?.(r),
                  )}
                >
                  {c.render(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
