import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { EMPTY, formatNumber } from "@/lib/format";

/** 損益金額：四捨五入到元；台股慣例紅漲綠跌。 */
export const signed = (v: number | null) =>
  v === null ? EMPTY : `${Math.round(v) > 0 ? "+" : ""}${formatNumber(Math.round(v) || 0, 0)}`;
export const trend = (v: number | null) =>
  v === null || Math.round(v) === 0 ? "" : v > 0 ? "text-up" : "text-down";

// relative：讓 sr-only（絕對定位）留在捲動範圍內，否則手機版整頁會被撐寬
export const scroller = "relative overflow-x-auto rounded-md border";
export const th = "border-b px-3 py-2 font-medium whitespace-nowrap";
export const td = "border-b px-3 py-2 whitespace-nowrap";

export function TableSection({
  id,
  title,
  extra,
  children,
}: {
  id: string;
  title: string;
  extra?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id={id} className="text-lg font-semibold">
          {title}
        </h2>
        {extra}
      </div>
      {children}
    </section>
  );
}

export function SecurityCell({ code, name, etf }: { code: string; name: string; etf: boolean }) {
  const label = (
    <>
      <span className="font-mono text-xs text-muted-foreground">{code}</span>
      <span className="ml-2 font-medium">{name}</span>
    </>
  );
  return (
    <>
      <Link
        href={`/${etf ? "etfs" : "stocks"}/${code}` as Route}
        className="hover:underline"
        prefetch={false}
      >
        {label}
      </Link>
      {etf && (
        <Badge variant="secondary" className="ml-2">
          ETF
        </Badge>
      )}
    </>
  );
}
