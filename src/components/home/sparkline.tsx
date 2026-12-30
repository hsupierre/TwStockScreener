"use client";

import { type PointerEvent, useState } from "react";

import { formatNumber } from "@/lib/format";
import type { IndexPoint } from "@/lib/market-index";

const PAD = 6; // 上下留白（%），線條與圓點才不會被切到

/** 小走勢圖。滑鼠移到（或手指按住）某一天時，下方文字改為當天的數值。 */
export function Sparkline({ name, points }: { name: string; points: readonly IndexPoint[] }) {
  const [active, setActive] = useState<number | null>(null);
  if (points.length < 2) return null;

  const closes = points.map((p) => p.close);
  const min = Math.min(...closes);
  const max = Math.max(...closes);
  const last = points.length - 1;
  const x = (i: number) => (i / last) * 100;
  const y = (v: number) => (max === min ? 50 : PAD + ((max - v) / (max - min)) * (100 - PAD * 2));
  const range = `${formatNumber(min)}～${formatNumber(max)}`;
  const marked = active ?? last;
  const point = points[marked]!;

  function onPointer(e: PointerEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    if (box.width === 0) return;
    const ratio = (e.clientX - box.left) / box.width;
    setActive(Math.round(Math.min(1, Math.max(0, ratio)) * last));
  }

  return (
    <>
      <div
        role="img"
        aria-label={`${name}近 3 個月走勢，收盤介於 ${range}`}
        className="relative mt-2 h-14 touch-pan-y text-muted-foreground"
        onPointerDown={onPointer}
        onPointerMove={onPointer}
        onPointerLeave={() => setActive(null)}
        onPointerCancel={() => setActive(null)}
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="size-full" aria-hidden>
          <polyline
            points={points.map((p, i) => `${x(i).toFixed(2)},${y(p.close).toFixed(2)}`).join(" ")}
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {active !== null && (
          <span className="absolute inset-y-0 w-px bg-border" style={{ left: `${x(active)}%` }} aria-hidden />
        )}
        <span
          className="absolute size-2 -translate-1/2 rounded-full bg-foreground ring-2 ring-background"
          style={{ left: `${x(marked)}%`, top: `${y(point.close)}%` }}
          aria-hidden
        />
      </div>
      <p className="tabular mt-1 text-xs text-muted-foreground">
        {active === null ? `近 3 個月　${range}` : `${point.date}　${formatNumber(point.close)}`}
      </p>
    </>
  );
}
