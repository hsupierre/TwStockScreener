import type { FeeSettings, SecurityKind, Side } from "./types";

/** 券商手續費上限（公定費率）0.1425% */
export const COMMISSION_RATE = 0.001425;
export const DEFAULT_FEE_SETTINGS: FeeSettings = { fee_discount: 1, min_fee: 20 };

/**
 * 無條件捨去到元。價格最多 4 位小數、股數是整數，乘積是 0.0001 的倍數，
 * 所以加上半個最小單位，就能抵銷浮點誤差（例如 88.85 × 100 = 8884.999…）。
 */
const floorTwd = (v: number) => Math.floor(v + 0.00005);

/** 成交金額（元，未滿 1 元捨去）。 */
export const tradeAmount = (price: number, shares: number) => floorTwd(price * shares);

/** 手續費：成交金額 × 0.1425% × 折扣，未滿 1 元捨去，不低於最低手續費；0 元取得（配股）不收。 */
export function commission(amount: number, settings: FeeSettings): number {
  if (amount <= 0) return 0;
  return Math.max(settings.min_fee, floorTwd(amount * COMMISSION_RATE * settings.fee_discount));
}

/**
 * 賣出的證券交易稅率（依賣出日期）：
 * - 個股 0.3%；ETF 0.1%
 * - 債券 ETF（代號 B）停徵：證券交易稅條例第 2 條之 1，2026-12-22 三讀延長到 2036-12-31
 * - 主動式債券 ETF（代號 D）：同一次修法納入，2027-01-01 起停徵到 2036-12-31
 * - 槓桿、反向型（L、R）即使追蹤債券也不適用停徵
 * 現股當沖（0.15%）無法從單筆紀錄判斷，由使用者自行修改稅額。
 */
export function taxRate(code: string, kind: SecurityKind, tradeDate: string): number {
  if (kind === "stock") return 0.003;
  const suffix = code.at(-1);
  if (tradeDate <= "2036-12-31") {
    if (suffix === "B") return 0;
    if (suffix === "D" && tradeDate >= "2027-01-01") return 0;
  }
  return 0.001;
}

/** 系統試算的手續費與稅，使用者可以改成券商對帳單上的實際金額。 */
export function estimateCosts(
  trade: { code: string; kind: SecurityKind; side: Side; trade_date: string; price: number; shares: number },
  settings: FeeSettings,
): { amount: number; fee: number; tax: number } {
  const amount = tradeAmount(trade.price, trade.shares);
  return {
    amount,
    fee: commission(amount, settings),
    tax: trade.side === "sell" ? floorTwd(amount * taxRate(trade.code, trade.kind, trade.trade_date)) : 0,
  };
}
