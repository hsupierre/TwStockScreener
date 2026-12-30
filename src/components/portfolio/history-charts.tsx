"use client";

import { CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from "recharts";

import { type ChartConfig, ChartContainer, ChartTooltip } from "@/components/ui/chart";
import { formatNumber, formatPercent } from "@/lib/format";
import type { ReturnPoint } from "@/lib/portfolio/history";

type Key = "portfolioPct" | "benchmarkPct" | "value" | "cost";
interface Series {
  key: Key;
  label: string;
  /** 比較的基準用灰色虛線，不只靠顏色區分 */
  reference: boolean;
}

export type HistoryMode = "return" | "value";
const MODES: Record<
  HistoryMode,
  { name: string; series: [Series, Series]; format: (v: number | null) => string }
> = {
  return: {
    name: "累積報酬率",
    series: [
      { key: "portfolioPct", label: "我的持倉", reference: false },
      { key: "benchmarkPct", label: "大盤（含股利）", reference: true },
    ],
    format: (v) => formatPercent(v, 2, { signed: true }),
  },
  value: {
    name: "市值與成本",
    series: [
      { key: "value", label: "市值", reference: false },
      { key: "cost", label: "持股成本", reference: true },
    ],
    format: (v) => `${formatNumber(v, 0)} 元`,
  },
};
const color = (s: Series) => (s.reference ? "var(--muted-foreground)" : "var(--ma20)");
const DASH = "5 4";

/** 座標軸的金額：萬、億，避免數字太長。 */
function axisMoney(v: number): string {
  if (Math.abs(v) >= 1e8) return `${formatNumber(v / 1e8, 1)}億`;
  if (Math.abs(v) >= 1e4) return `${formatNumber(v / 1e4, Math.abs(v) >= 1e5 ? 0 : 1)}萬`;
  return formatNumber(v, 0);
}

function Swatch({ series }: { series: Series }) {
  return (
    <svg width="18" height="4" aria-hidden className="shrink-0">
      <line
        x1="0"
        x2="18"
        y1="2"
        y2="2"
        stroke={color(series)}
        strokeWidth="2"
        strokeDasharray={series.reference ? DASH : undefined}
      />
    </svg>
  );
}

function HistoryTooltip({
  active,
  payload,
  mode,
}: {
  active?: boolean;
  payload?: { payload: ReturnPoint }[];
  mode: HistoryMode;
}) {
  const p = payload?.[0]?.payload;
  if (!active || !p) return null;
  return (
    <div className="tabular grid min-w-40 gap-1 rounded-lg border bg-background px-2.5 py-1.5 text-xs shadow-xl">
      <p className="font-medium">{p.date}</p>
      {MODES[mode].series.map((s) => (
        <p key={s.key} className="flex items-center gap-1.5">
          <Swatch series={s} />
          <span className="text-muted-foreground">{s.label}</span>
          <span className="ml-auto pl-3">{MODES[mode].format(p[s.key])}</span>
        </p>
      ))}
    </div>
  );
}

export function HistoryChart({ data, mode }: { data: readonly ReturnPoint[]; mode: HistoryMode }) {
  const { name, series } = MODES[mode];
  const config = Object.fromEntries(
    series.map((s) => [s.key, { label: s.label, color: color(s) }]),
  ) satisfies ChartConfig;
  return (
    <div
      role="img"
      aria-label={`${name}走勢，${data[0]!.date} 到 ${data.at(-1)!.date}，共 ${data.length} 個交易日`}
      className="flex flex-col gap-2"
    >
      <ul className="flex flex-wrap justify-end gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {series.map((s) => (
          <li key={s.key} className="flex items-center gap-1.5">
            <Swatch series={s} />
            {s.label}
          </li>
        ))}
      </ul>
      <ChartContainer config={config} className="aspect-auto h-72 w-full">
        <LineChart data={[...data]} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
          <CartesianGrid vertical={false} />
          <XAxis
            dataKey="date"
            tickLine={false}
            axisLine={false}
            minTickGap={40}
            tickMargin={8}
            tickFormatter={(d: string) => d.slice(2).replaceAll("-", "/")}
          />
          <YAxis
            domain={["auto", "auto"]}
            tickLine={false}
            axisLine={false}
            width={56}
            tickFormatter={(v: number) => (mode === "return" ? `${formatNumber(v, 0)}%` : axisMoney(v))}
          />
          {mode === "return" && <ReferenceLine y={0} stroke="var(--border)" />}
          <ChartTooltip cursor={{ stroke: "var(--border)" }} content={<HistoryTooltip mode={mode} />} />
          {[...series].reverse().map((s) => (
            <Line
              key={s.key}
              dataKey={s.key}
              // 成本只在買賣時改變，用階梯線
              type={s.key === "cost" ? "stepAfter" : "linear"}
              stroke={color(s)}
              strokeWidth={2}
              strokeDasharray={s.reference ? DASH : undefined}
              dot={false}
              connectNulls
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ChartContainer>
    </div>
  );
}
