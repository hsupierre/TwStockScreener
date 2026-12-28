import { estimateCosts, tradeAmount } from "./fees";
import type { FeeSettings, Quote, Transaction } from "./types";

/** 同一天依輸入順序（先買後賣、先賣後買的均價不同）。 */
export function sortTransactions<T extends Pick<Transaction, "trade_date" | "created_at" | "id">>(
  transactions: readonly T[],
): T[] {
  const key = (t: T) => `${t.trade_date}|${t.created_at}|${t.id}`;
  return [...transactions].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}

export interface Oversell {
  id: string;
  code: string;
  trade_date: string;
  /** 賣出當時持有的股數 */
  held: number;
  shares: number;
}

interface Position {
  shares: number;
  /** 目前持股的成本（含買進手續費） */
  cost: number;
  realized: number;
}

interface Ledger {
  positions: Map<string, Position>;
  /** 每一筆賣出的已實現損益（交易 id → 元） */
  realizedById: Map<string, number>;
  /** 第一筆賣出超過持有股數的交易 */
  oversell: Oversell | null;
}

/** 依時間順序計算每一檔的持股、成本（移動平均法）與已實現損益。 */
export function buildLedger(transactions: readonly Transaction[]): Ledger {
  const positions = new Map<string, Position>();
  const realizedById = new Map<string, number>();
  let oversell: Oversell | null = null;

  for (const t of sortTransactions(transactions)) {
    const p = positions.get(t.code) ?? { shares: 0, cost: 0, realized: 0 };
    positions.set(t.code, p);
    const amount = tradeAmount(t.price, t.shares);
    if (t.side === "buy") {
      p.shares += t.shares;
      p.cost += amount + t.fee;
      continue;
    }
    if (t.shares > p.shares) {
      // 儲存前就會擋下；資料仍不一致時（例如兩個分頁同時修改）略過這筆，畫面會提示
      oversell ??= {
        id: t.id,
        code: t.code,
        trade_date: t.trade_date,
        held: p.shares,
        shares: t.shares,
      };
      continue;
    }
    // 全部賣出時直接用剩餘成本，避免除法誤差留下零頭
    const soldCost = t.shares === p.shares ? p.cost : (p.cost / p.shares) * t.shares;
    const profit = amount - t.fee - t.tax - soldCost;
    p.shares -= t.shares;
    p.cost -= soldCost;
    p.realized += profit;
    realizedById.set(t.id, profit);
  }
  return { positions, realizedById, oversell };
}

export interface Holding {
  code: string;
  name: string;
  quote: Quote | null;
  shares: number;
  cost: number;
  /** 平均成本（元／股，含買進手續費） */
  avgCost: number;
  /** 以下沒有收盤價時為 null */
  marketValue: number | null;
  /** 市值扣掉預估的賣出手續費與稅，再減成本 */
  unrealized: number | null;
  returnPct: number | null;
  /** 占總市值的百分比 */
  weight: number | null;
}

export interface PortfolioSummary {
  holdings: Holding[];
  marketValue: number;
  /** 有收盤價的持股成本（和市值、未實現損益同一範圍） */
  cost: number;
  unrealized: number;
  returnPct: number | null;
  realized: number;
  /** 最近一個交易日的損益 */
  dayChange: number;
  /** 最新的收盤日期 */
  priceDate: string | null;
  /** 沒有收盤價、未計入市值的持股數 */
  unpriced: number;
  realizedById: Map<string, number>;
  oversell: Oversell | null;
}

/**
 * 某一檔在「最近一個交易日」的損益（不含費用）：
 * 收盤市值 − 前一日市值 − 當天買進金額 + 當天賣出金額。當天買進、賣出、全部出清都適用。
 */
function dayChangeOf(transactions: readonly Transaction[], quote: Quote): number {
  const { close, change, price_date } = quote;
  if (close === null || change === null || price_date === null) return 0;
  let start = 0;
  let end = 0;
  let flow = 0;
  for (const t of transactions) {
    if (t.trade_date > price_date) continue; // 收盤價還沒更新到這筆交易的日期
    const signed = t.side === "buy" ? t.shares : -t.shares;
    end += signed;
    if (t.trade_date < price_date) start += signed;
    else flow += t.price * signed;
  }
  return end * close - start * (close - change) - flow;
}

export function summarize(
  transactions: readonly Transaction[],
  quotes: Readonly<Record<string, Quote>>,
  settings: FeeSettings,
): PortfolioSummary {
  const { positions, realizedById, oversell } = buildLedger(transactions);
  const holdings: Holding[] = [];
  let realized = 0;
  for (const [code, p] of positions) {
    realized += p.realized;
    if (p.shares === 0) continue;
    const quote = quotes[code] ?? null;
    const close = quote?.close ?? null;
    let marketValue: number | null = null;
    let unrealized: number | null = null;
    if (quote && close !== null) {
      const { amount, fee, tax } = estimateCosts(
        {
          code,
          kind: quote.kind,
          side: "sell",
          trade_date: quote.price_date ?? "",
          price: close,
          shares: p.shares,
        },
        settings,
      );
      marketValue = amount;
      unrealized = amount - fee - tax - p.cost;
    }
    holdings.push({
      code,
      name: quote?.name ?? code,
      quote,
      shares: p.shares,
      cost: p.cost,
      avgCost: p.cost / p.shares,
      marketValue,
      unrealized,
      returnPct: unrealized !== null && p.cost > 0 ? (unrealized / p.cost) * 100 : null,
      weight: null,
    });
  }

  const priced = holdings.filter((h) => h.marketValue !== null);
  const sum = (f: (h: Holding) => number | null) => priced.reduce((acc, h) => acc + (f(h) ?? 0), 0);
  const marketValue = sum((h) => h.marketValue);
  const cost = sum((h) => h.cost);
  const unrealized = sum((h) => h.unrealized);
  for (const h of priced) h.weight = marketValue > 0 ? (h.marketValue! / marketValue) * 100 : null;
  holdings.sort((a, b) => (b.marketValue ?? -1) - (a.marketValue ?? -1) || a.code.localeCompare(b.code));

  // 不用 Map.groupBy：iOS 17.4 以前的 Safari 沒有支援
  const byCode = new Map<string, Transaction[]>();
  for (const t of transactions) {
    const list = byCode.get(t.code);
    if (list) list.push(t);
    else byCode.set(t.code, [t]);
  }
  const used = [...byCode.keys()].flatMap((c) => quotes[c] ?? []);
  const dates = used.flatMap((q) => q.price_date ?? []).sort();
  const priceDate = dates.at(-1) ?? null;
  // 只加總最新交易日的股票：沒有更新的（例如當天沒成交的 ETF）不能把前幾天的漲跌算進來
  const dayChange = used
    .filter((q) => q.price_date === priceDate)
    .reduce((acc, q) => acc + dayChangeOf(byCode.get(q.code)!, q), 0);

  return {
    holdings,
    marketValue,
    cost,
    unrealized,
    returnPct: cost > 0 ? (unrealized / cost) * 100 : null,
    realized,
    dayChange,
    priceDate,
    unpriced: holdings.length - priced.length,
    realizedById,
    oversell,
  };
}
