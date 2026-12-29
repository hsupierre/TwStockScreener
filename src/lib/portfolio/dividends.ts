import { sortTransactions } from "./compute";
import type { Dividend, DividendInput, ExEvent, Transaction } from "./types";

/** 配股通常在除權後 1～2 個月入帳；這段期間的 0 元買進視為已經用交易紀錄記錄過配股。 */
const GIFT_BUY_DAYS = 120;

const addDays = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** 股數 × 每股（或每千股）股利，未滿 1 元／1 股捨去；加上極小值抵銷浮點誤差。 */
const floorShares = (v: number) => Math.floor(v + 1e-6);
export const estimateCash = (shares: number, perShare: number) => floorShares(shares * perShare);
export const estimateStock = (shares: number, per1000: number) => floorShares((shares * per1000) / 1000);

const dividendKey = (d: Pick<Dividend, "code" | "ex_date">) => `${d.code}|${d.ex_date}`;

/** 某一天開盤前持有的股數（除權息日當天才買的不能參加）。 */
export function sharesHeldBefore(
  transactions: readonly Transaction[],
  dividends: readonly Pick<Dividend, "code" | "ex_date" | "stock_shares">[],
  code: string,
  day: string,
): number {
  let shares = 0;
  const steps = [
    ...sortTransactions(transactions.filter((t) => t.code === code && t.trade_date < day)).map((t) => ({
      day: t.trade_date,
      order: 1,
      change: t.side === "buy" ? t.shares : -t.shares,
    })),
    ...dividends
      .filter((d) => d.code === code && d.ex_date < day)
      .map((d) => ({ day: d.ex_date, order: 0, change: d.stock_shares })),
  ].sort((a, b) => (a.day === b.day ? a.order - b.order : a.day < b.day ? -1 : 1));
  // 賣超的那一筆不計入（與 buildLedger 相同）
  for (const s of steps) if (shares + s.change >= 0) shares += s.change;
  return shares;
}

export interface Suggestion {
  code: string;
  ex_date: string;
  /** 除權息前持有的股數 */
  shares: number;
  /** 每股現金股利；null 代表官方明細還沒取得，需要自行填寫 */
  cashPerShare: number | null;
  stockPer1000: number | null;
  cash: number | null;
  stock_shares: number | null;
  /** 已經用 0 元買進記錄過配股，所以配股預設為 0 */
  giftRecorded: boolean;
}

/** 依持股試算某次除權息的股利。 */
export function estimateDividend(
  event: ExEvent,
  shares: number,
  transactions: readonly Transaction[],
): Suggestion {
  const until = addDays(event.trade_date, GIFT_BUY_DAYS);
  const stock = event.stock_per_1000 === null ? null : estimateStock(shares, event.stock_per_1000);
  const giftRecorded =
    stock !== 0 &&
    transactions.some(
      (t) =>
        t.code === event.code &&
        t.side === "buy" &&
        t.price === 0 &&
        t.trade_date >= event.trade_date &&
        t.trade_date <= until,
    );
  return {
    code: event.code,
    ex_date: event.trade_date,
    shares,
    cashPerShare: event.cash_dividend,
    stockPer1000: event.stock_per_1000,
    cash: event.cash_dividend === null ? null : estimateCash(shares, event.cash_dividend),
    stock_shares: giftRecorded ? 0 : stock,
    giftRecorded,
  };
}

/**
 * 持有期間發生、還沒有紀錄的除權息，新的在前。
 * 前面還沒確認的配股會先算進後面的持股，全部入帳時每一筆的股數才會正確。
 */
export function suggestDividends(
  transactions: readonly Transaction[],
  dividends: readonly Dividend[],
  events: readonly ExEvent[],
  today: string,
): Suggestion[] {
  const recorded = new Set(dividends.map(dividendKey));
  const pending = events
    .filter((e) => e.trade_date <= today && !recorded.has(`${e.code}|${e.trade_date}`))
    .filter((e) => e.cash_dividend !== 0 || e.stock_per_1000 !== 0) // 只有現金增資
    .sort((a, b) => (a.trade_date < b.trade_date ? -1 : 1));
  const assumed: Pick<Dividend, "code" | "ex_date" | "stock_shares">[] = [...dividends];
  const out: Suggestion[] = [];
  for (const e of pending) {
    const shares = sharesHeldBefore(transactions, assumed, e.code, e.trade_date);
    if (shares <= 0) continue;
    const s = estimateDividend(e, shares, transactions);
    if (s.cash === 0 && s.stock_shares === 0) continue; // 零股太少，或配股已經記錄
    out.push(s);
    assumed.push({ code: e.code, ex_date: e.trade_date, stock_shares: s.stock_shares ?? 0 });
  }
  return out.reverse();
}

/** 可以直接入帳的試算（官方明細齊全）。 */
export const isComplete = (s: Suggestion): s is Suggestion & { cash: number; stock_shares: number } =>
  s.cash !== null && s.stock_shares !== null;

export const toDividendInput = (s: Suggestion): DividendInput => ({
  code: s.code,
  ex_date: s.ex_date,
  shares: s.shares,
  cash: s.cash ?? 0,
  stock_shares: s.stock_shares ?? 0,
  note: "",
});

/** 現金與配股都是 0：會員選擇不入帳。 */
export const isSkipped = (d: Pick<Dividend, "cash" | "stock_shares">) => d.cash === 0 && d.stock_shares === 0;
