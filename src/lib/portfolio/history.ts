import { createLedger, sortTransactions } from "./compute";
import { tradeAmount } from "./fees";
import type { Dividend, Transaction } from "./types";

/** 一檔的歷史收盤價，日期由舊到新；是成交當時的價格，沒有還原分割。 */
export interface CloseSeries {
  code: string;
  dates: readonly string[];
  closes: readonly number[];
}

/** 加權報酬指數（含股利）；當天還沒公布時為 null。 */
export interface BenchmarkPoint {
  date: string;
  close: number | null;
}

export interface HistoryPoint {
  date: string;
  /** 收盤市值 */
  value: number;
  /** 持股成本（含買進手續費） */
  cost: number;
  /** 時間加權的累積倍數，第一天為 1 */
  growth: number;
  benchmark: number | null;
}

export interface PortfolioHistory {
  points: HistoryPoint[];
  /** 沒有歷史收盤價，完全沒有計入的代號 */
  excluded: string[];
}

/** 依日期往後推進，取得某一天（含）以前最近一次的收盤價。 */
function priceCursor(series: CloseSeries) {
  let next = 0;
  return (day: string): number | null => {
    while (next < series.dates.length && series.dates[next]! <= day) next++;
    return next === 0 ? null : series.closes[next - 1]!;
  };
}

/**
 * 每個交易日收盤的市值、成本與報酬率，從有歷史股價或第一筆交易（較晚的那天）開始。
 *
 * 報酬率用時間加權：每天的倍數＝（收盤市值＋當天賣出所得＋當天股利）÷（前一天市值＋當天買進支出），
 * 再逐日相乘。加碼或賣出不會影響報酬率，才能和大盤比較。
 */
export function buildHistory(
  allTransactions: readonly Transaction[],
  allDividends: readonly Dividend[],
  series: readonly CloseSeries[],
  benchmark: readonly BenchmarkPoint[],
): PortfolioHistory {
  const priced = series.filter((s) => s.dates.length > 0);
  const cursors = new Map(priced.map((s) => [s.code, priceCursor(s)]));
  const transactions = sortTransactions(allTransactions.filter((t) => cursors.has(t.code)));
  const dividends = [...allDividends]
    .filter((d) => cursors.has(d.code))
    .sort((a, b) => (a.ex_date < b.ex_date ? -1 : a.ex_date > b.ex_date ? 1 : 0));
  const coverage = priced.reduce((min, s) => (s.dates[0]! < min ? s.dates[0]! : min), "9999");
  // 很久以前就賣光的（例如已下市）不影響這段走勢，不用提醒
  const excluded = [...new Set(allTransactions.map((t) => t.code))].filter((code) => {
    if (cursors.has(code)) return false;
    const own = allTransactions.filter((t) => t.code === code);
    const shares = own.reduce((acc, t) => acc + (t.side === "buy" ? t.shares : -t.shares), 0);
    return shares > 0 || own.some((t) => t.trade_date >= coverage);
  });
  if (transactions.length === 0) return { points: [], excluded };

  const first = transactions[0]!.trade_date;
  const start = first > coverage ? first : coverage;

  const { ledger, trade, applyDividends } = createLedger(dividends);
  const lastTradePrice = new Map<string, number>();
  const points: HistoryPoint[] = [];
  let nextTrade = 0;
  let nextDividend = 0;
  let previous = 0;
  let growth = 1;

  for (const { date, close } of benchmark) {
    if (date < start) continue;
    let bought = 0;
    let received = 0;
    // 包含上一個交易日之後的假日
    for (; nextTrade < transactions.length && transactions[nextTrade]!.trade_date <= date; nextTrade++) {
      const t = transactions[nextTrade]!;
      if (t.price > 0) lastTradePrice.set(t.code, t.price);
      if (!trade(t)) continue;
      const amount = tradeAmount(t.price, t.shares);
      if (t.side === "buy") bought += amount + t.fee;
      else received += amount - t.fee - t.tax;
    }
    applyDividends(date);
    for (; nextDividend < dividends.length && dividends[nextDividend]!.ex_date <= date; nextDividend++) {
      received += dividends[nextDividend]!.cash;
    }

    let value = 0;
    let cost = 0;
    for (const [code, p] of ledger.positions) {
      // 游標只能往後走，所以沒有持股時也要推進；上市前買進的（例如申購）先以成交價計算
      const price = cursors.get(code)!(date) ?? lastTradePrice.get(code) ?? 0;
      if (p.shares === 0) continue;
      value += tradeAmount(price, p.shares);
      cost += p.cost;
    }
    // 第一天是起點：之前的買賣都不算在報酬率裡
    if (points.length > 0 && previous + bought > 0) growth *= (value + received) / (previous + bought);
    points.push({ date, value, cost: Math.round(cost), growth, benchmark: close });
    previous = value;
  }
  return { points, excluded };
}

export const HISTORY_RANGES = [
  { id: "3m", label: "3 個月", months: 3 },
  { id: "6m", label: "6 個月", months: 6 },
  { id: "1y", label: "1 年", months: 12 },
  { id: "all", label: "全部", months: null },
] as const;
export type HistoryRange = (typeof HISTORY_RANGES)[number]["id"];

export interface ReturnPoint extends HistoryPoint {
  /** 以期間第一天為 0 的累積報酬率（%） */
  portfolioPct: number;
  benchmarkPct: number | null;
}

/** 取出期間，並把兩條線都改成從 0% 開始。 */
export function sliceHistory(points: readonly HistoryPoint[], range: HistoryRange): ReturnPoint[] {
  const last = points.at(-1);
  if (!last) return [];
  const { months } = HISTORY_RANGES.find((r) => r.id === range)!;
  let from = "";
  if (months !== null) {
    const d = new Date(`${last.date}T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - months);
    from = d.toISOString().slice(0, 10);
  }
  const selected = points.filter((p) => p.date >= from);
  const base = selected[0]!;
  const baseIndex = selected.find((p) => p.benchmark !== null)?.benchmark ?? null;
  return selected.map((p) => ({
    ...p,
    portfolioPct: base.growth > 0 ? (p.growth / base.growth - 1) * 100 : 0,
    benchmarkPct: p.benchmark !== null && baseIndex !== null ? (p.benchmark / baseIndex - 1) * 100 : null,
  }));
}

/** 只列出比全部資料短的期間，再加上「全部」。 */
export function availableRanges(points: readonly HistoryPoint[]): HistoryRange[] {
  return HISTORY_RANGES.filter(
    ({ id, months }) => months === null || sliceHistory(points, id).length < points.length,
  ).map((r) => r.id);
}
