import type { Tables } from "@/types/database";

export type Side = "buy" | "sell";
export type SecurityKind = "stock" | "etf";

export type Transaction = Pick<
  Tables<"portfolio_transactions">,
  "id" | "code" | "trade_date" | "shares" | "price" | "fee" | "tax" | "note" | "created_at"
> & { side: Side };

/** 使用者填寫的內容（id、建立時間由資料庫產生）。 */
export type TransactionInput = Omit<Transaction, "id" | "created_at">;

/** 會員確認入帳的股利；shares 是入帳時除權息前的持股，用來發現之後交易紀錄有變動。 */
export type Dividend = Pick<
  Tables<"portfolio_dividends">,
  "id" | "code" | "ex_date" | "shares" | "cash" | "stock_shares" | "note"
>;
export type DividendInput = Omit<Dividend, "id">;

/** 官方的除權息資料；明細還沒取得時為 null。 */
export type ExEvent = Pick<Tables<"ex_rights">, "code" | "trade_date" | "cash_dividend" | "stock_per_1000">;

export interface Security {
  code: string;
  name: string;
  kind: SecurityKind;
}

/** 最新收盤價；下市或沒有成交紀錄時 close 為 null。 */
export interface Quote extends Security {
  close: number | null;
  change: number | null;
  price_date: string | null;
}

export interface FeeSettings {
  /** 手續費折扣：1 = 無折扣，0.6 = 6 折 */
  fee_discount: number;
  /** 每筆最低手續費（元） */
  min_fee: number;
}
