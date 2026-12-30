/** 首頁的大盤指數。 */

export interface IndexRow {
  market: string;
  trade_date: string;
  close: number;
  change: number | null;
  turnover: number | null;
}

export interface IndexPoint {
  date: string;
  close: number;
}

export interface MarketIndex {
  name: string;
  date: string;
  close: number;
  change: number | null;
  changePct: number | null;
  /** 市場成交金額（元） */
  turnover: number | null;
  /** 由舊到新 */
  history: IndexPoint[];
}

export const INDEX_NAMES = { twse: "加權指數", tpex: "櫃買指數" } as const;
export type IndexMarket = keyof typeof INDEX_NAMES;

/** 近 3 個月約 62 個交易日 */
export const INDEX_HISTORY_DAYS = 62;

/** rows 由新到舊；還沒有資料時回傳 null。 */
export function toMarketIndex(market: IndexMarket, rows: readonly IndexRow[]): MarketIndex | null {
  const last = rows[0];
  if (!last) return null;
  const { trade_date: date, close, change, turnover } = last;
  return {
    name: INDEX_NAMES[market],
    date,
    close,
    change,
    changePct: change === null ? null : (change / (close - change)) * 100,
    turnover,
    history: rows.map((r) => ({ date: r.trade_date, close: r.close })).reverse(),
  };
}
