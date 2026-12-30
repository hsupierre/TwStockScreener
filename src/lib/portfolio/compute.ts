import { estimateCosts, tradeAmount } from "./fees";
import type { Dividend, FeeSettings, Quote, Transaction } from "./types";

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
  /** 收到的現金股利總額 */
  dividends: number;
  /** 其中屬於目前持股的部分；賣出時依股數比例扣除，含息報酬率才能和成本對應 */
  openDividends: number;
}

interface Ledger {
  positions: Map<string, Position>;
  /** 每一筆賣出的已實現損益（交易 id → 元） */
  realizedById: Map<string, number>;
  /** 每一筆股利在除權息前的持股（股利 id → 股） */
  heldByDividend: Map<string, number>;
  /** 第一筆賣出超過持有股數的交易 */
  oversell: Oversell | null;
}

/**
 * 依時間順序計算每一檔的持股、成本（移動平均法）、已實現損益與股利。
 * 股利在除權息日的交易之前計算；配股的成本是 0，所以均價會下降，現金股利不影響成本。
 * 交易必須依 sortTransactions 的順序傳入。
 */
export function createLedger(dividends: readonly Dividend[]) {
  const positions = new Map<string, Position>();
  const realizedById = new Map<string, number>();
  const heldByDividend = new Map<string, number>();
  const ledger: Ledger = { positions, realizedById, heldByDividend, oversell: null };
  const positionOf = (code: string) => {
    const p = positions.get(code) ?? { shares: 0, cost: 0, realized: 0, dividends: 0, openDividends: 0 };
    positions.set(code, p);
    return p;
  };

  const queue = [...dividends].sort((a, b) => (a.ex_date < b.ex_date ? -1 : a.ex_date > b.ex_date ? 1 : 0));
  let next = 0;
  /** 計入這一天（含）以前的股利；null 代表全部 */
  const applyDividends = (until: string | null) => {
    for (; next < queue.length && (until === null || queue[next]!.ex_date <= until); next++) {
      const d = queue[next]!;
      const p = positionOf(d.code);
      heldByDividend.set(d.id, p.shares);
      p.dividends += d.cash;
      if (p.shares > 0) p.openDividends += d.cash;
      p.shares += d.stock_shares;
    }
  };

  /** 計入一筆交易；賣超的不計入，回傳 false */
  const trade = (t: Transaction): boolean => {
    applyDividends(t.trade_date);
    const p = positionOf(t.code);
    const amount = tradeAmount(t.price, t.shares);
    if (t.side === "buy") {
      p.shares += t.shares;
      p.cost += amount + t.fee;
      return true;
    }
    if (t.shares > p.shares) {
      // 儲存前就會擋下；資料仍不一致時（例如兩個分頁同時修改）略過這筆，畫面會提示
      ledger.oversell ??= {
        id: t.id,
        code: t.code,
        trade_date: t.trade_date,
        held: p.shares,
        shares: t.shares,
      };
      return false;
    }
    // 全部賣出時直接用剩餘成本，避免除法誤差留下零頭
    const soldCost = t.shares === p.shares ? p.cost : (p.cost / p.shares) * t.shares;
    const profit = amount - t.fee - t.tax - soldCost;
    p.openDividends = t.shares === p.shares ? 0 : p.openDividends * (1 - t.shares / p.shares);
    p.shares -= t.shares;
    p.cost -= soldCost;
    p.realized += profit;
    realizedById.set(t.id, profit);
    return true;
  };
  return { ledger, trade, applyDividends };
}

export function buildLedger(
  transactions: readonly Transaction[],
  dividends: readonly Dividend[] = [],
): Ledger {
  const { ledger, trade, applyDividends } = createLedger(dividends);
  for (const t of sortTransactions(transactions)) trade(t);
  applyDividends(null);
  return ledger;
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
  /** 目前持股已收到的現金股利（部分賣出後依比例計算） */
  dividends: number;
  /** 含息報酬率：（未實現損益＋目前持股的股利）÷ 成本 */
  totalReturnPct: number | null;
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
  /** 累計收到的現金股利（包含已賣出的股票） */
  dividends: number;
  /** 含息總損益：未實現＋已實現＋現金股利 */
  totalProfit: number;
  /** 最近一個交易日的損益 */
  dayChange: number;
  /** 最新的收盤日期 */
  priceDate: string | null;
  /** 沒有收盤價、未計入市值的持股數 */
  unpriced: number;
  realizedById: Map<string, number>;
  heldByDividend: Map<string, number>;
  oversell: Oversell | null;
}

/**
 * 某一檔在「最近一個交易日」的損益（不含費用）：
 * 收盤市值 − 前一日市值 − 當天買進金額 + 當天賣出金額。當天買進、賣出、全部出清都適用。
 * 除權息日的漲跌是以參考價計算，所以當天配發的股數也算在前一日，股利不會被當成虧損。
 */
function dayChangeOf(
  transactions: readonly Transaction[],
  dividends: readonly Dividend[],
  quote: Quote,
): number {
  const { close, change, price_date } = quote;
  if (close === null || change === null || price_date === null) return 0;
  const stock = dividends.reduce((acc, d) => acc + (d.ex_date <= price_date ? d.stock_shares : 0), 0);
  let start = stock;
  let end = stock;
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
  dividends: readonly Dividend[] = [],
): PortfolioSummary {
  const { positions, realizedById, heldByDividend, oversell } = buildLedger(transactions, dividends);
  const holdings: Holding[] = [];
  let realized = 0;
  let received = 0;
  for (const [code, p] of positions) {
    realized += p.realized;
    received += p.dividends;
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
      dividends: p.openDividends,
      totalReturnPct:
        unrealized !== null && p.cost > 0 ? ((unrealized + p.openDividends) / p.cost) * 100 : null,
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
    .reduce(
      (acc, q) =>
        acc +
        dayChangeOf(
          byCode.get(q.code)!,
          dividends.filter((d) => d.code === q.code),
          q,
        ),
      0,
    );

  return {
    holdings,
    marketValue,
    cost,
    unrealized,
    returnPct: cost > 0 ? (unrealized / cost) * 100 : null,
    realized,
    dividends: received,
    totalProfit: unrealized + realized + received,
    dayChange,
    priceDate,
    unpriced: holdings.length - priced.length,
    realizedById,
    heldByDividend,
    oversell,
  };
}
