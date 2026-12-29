import { buildLedger } from "./compute";
import type { Dividend, DividendInput, FeeSettings, Transaction, TransactionInput } from "./types";

export const NOTE_MAX = 100;
const MAX_SHARES = 100_000_000;
const MAX_PRICE = 1_000_000;
const MAX_CASH = 2_000_000_000;

/** 與資料庫的 check 相同；有問題時回傳給使用者看的訊息。 */
export function validateTransaction(t: TransactionInput, today: string): string | null {
  if (!t.code) return "請選擇股票";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t.trade_date) || t.trade_date < "1990-01-01") return "請輸入成交日期";
  if (t.trade_date > today) return "成交日期不能是未來";
  if (!Number.isInteger(t.shares) || t.shares < 1 || t.shares > MAX_SHARES) return "股數請輸入 1 以上的整數";
  if (!Number.isFinite(t.price) || t.price < 0 || t.price > MAX_PRICE) return "請輸入成交價";
  if (t.side === "sell" && t.price === 0) return "賣出的成交價必須大於 0";
  if (!Number.isInteger(t.fee) || t.fee < 0) return "手續費請輸入 0 以上的整數";
  if (!Number.isInteger(t.tax) || t.tax < 0) return "證交稅請輸入 0 以上的整數";
  if (t.note.length > NOTE_MAX) return `備註最多 ${NOTE_MAX} 個字`;
  return null;
}

export function validateDividend(d: DividendInput, today: string): string | null {
  if (!d.code) return "請選擇股票";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.ex_date) || d.ex_date < "1990-01-01") return "請輸入除權息日";
  if (d.ex_date > today) return "除權息日不能是未來";
  if (!Number.isInteger(d.cash) || d.cash < 0 || d.cash > MAX_CASH) return "現金股利請輸入 0 以上的整數";
  if (!Number.isInteger(d.stock_shares) || d.stock_shares < 0 || d.stock_shares > MAX_SHARES)
    return "配股請輸入 0 以上的整數";
  if (d.note.length > NOTE_MAX) return `備註最多 ${NOTE_MAX} 個字`;
  return null;
}

/** 變更後的紀錄若有賣出超過持有股數，回傳訊息（修改、刪除舊的買進也可能造成）。 */
export function oversellMessage(
  transactions: readonly Transaction[],
  dividends: readonly Dividend[] = [],
): string | null {
  const { oversell: o } = buildLedger(transactions, dividends);
  if (!o) return null;
  const n = (v: number) => v.toLocaleString("zh-TW");
  return `${o.code} 在 ${o.trade_date} 只持有 ${n(o.held)} 股，不能賣出 ${n(o.shares)} 股`;
}

export function validateSettings(s: FeeSettings): string | null {
  if (!Number.isFinite(s.fee_discount) || s.fee_discount < 0 || s.fee_discount > 1)
    return "折扣請輸入 0～10 折";
  if (!Number.isInteger(s.min_fee) || s.min_fee < 0 || s.min_fee > 1000)
    return "最低手續費請輸入 0～1,000 的整數";
  return null;
}
