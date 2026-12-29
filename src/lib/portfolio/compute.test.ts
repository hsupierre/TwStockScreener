import { describe, expect, it } from "vitest";

import { buildLedger, summarize } from "./compute";
import { DEFAULT_FEE_SETTINGS } from "./fees";
import type { Quote, Transaction } from "./types";
import { oversellMessage, validateSettings, validateTransaction } from "./validate";

let seq = 0;
const tx = (
  side: "buy" | "sell",
  trade_date: string,
  shares: number,
  price: number,
  extra: Partial<Transaction> = {},
): Transaction => {
  seq += 1;
  return {
    id: `t${seq}`,
    code: "2330",
    side,
    trade_date,
    shares,
    price,
    fee: 0,
    tax: 0,
    note: "",
    created_at: `2026-12-01T00:00:${String(seq % 60).padStart(2, "0")}Z`,
    ...extra,
  };
};
const quote = (over: Partial<Quote> = {}): Quote => ({
  code: "2330",
  name: "台積電",
  kind: "stock",
  close: 1100,
  change: 10,
  price_date: "2026-12-28",
  ...over,
});
const pos = (list: Transaction[], code = "2330") => buildLedger(list).positions.get(code)!;

describe("buildLedger（移動平均法）", () => {
  it("分批買進：均價含手續費", () => {
    const p = pos([
      tx("buy", "2026-01-02", 1000, 100, { fee: 142 }),
      tx("buy", "2026-02-02", 1000, 120, { fee: 171 }),
    ]);
    expect(p).toMatchObject({ shares: 2000, cost: 220_313, realized: 0 });
  });

  it("部分賣出：均價不變，損益扣除手續費與稅", () => {
    const list = [
      tx("buy", "2026-01-02", 1000, 100),
      tx("buy", "2026-02-02", 1000, 120),
      tx("sell", "2026-03-02", 500, 130, { fee: 92, tax: 195 }),
    ];
    const { positions, realizedById } = buildLedger(list);
    // 均價 110；65,000 − 92 − 195 − 55,000 = 9,713
    expect(positions.get("2330")).toMatchObject({ shares: 1500, cost: 165_000, realized: 9_713 });
    expect(realizedById.get(list[2]!.id)).toBe(9_713);
  });

  it("全部賣出後再買，成本重新計算", () => {
    const p = pos([
      tx("buy", "2026-01-02", 3, 100), // 除不盡的均價也不能留下零頭
      tx("buy", "2026-01-03", 4, 101),
      tx("sell", "2026-02-02", 5, 110),
      tx("sell", "2026-02-03", 2, 110),
      tx("buy", "2026-03-02", 10, 50),
    ]);
    expect(p.shares).toBe(10);
    expect(p.cost).toBe(500);
    expect(p.realized).toBeCloseTo(770 - 704, 6);
  });

  it("依日期計算，與輸入順序無關；同一天依輸入順序", () => {
    const sell = tx("sell", "2026-02-01", 1000, 110);
    const buy = tx("buy", "2026-01-01", 1000, 100); // 後輸入，但日期較早
    expect(buildLedger([sell, buy]).oversell).toBeNull();

    const sameDaySell = tx("sell", "2026-05-01", 1, 1);
    const sameDayBuy = tx("buy", "2026-05-01", 1, 1);
    expect(buildLedger([sameDayBuy, sameDaySell]).oversell).toMatchObject({ held: 0, shares: 1 });
  });

  it("配股：0 元買進會降低均價", () => {
    const p = pos([tx("buy", "2026-01-02", 1000, 110), tx("buy", "2026-08-02", 100, 0)]);
    expect(p.cost / p.shares).toBe(100);
  });

  it("賣超：回報第一筆，且不影響其他計算", () => {
    const list = [tx("buy", "2026-01-02", 100, 10), tx("sell", "2026-01-03", 101, 10)];
    expect(oversellMessage(list)).toBe("2330 在 2026-01-03 只持有 100 股，不能賣出 101 股");
    expect(pos(list).shares).toBe(100);
  });
});

describe("summarize", () => {
  it("規劃文件的例子：1,000 買進、漲到 1,100，未實現損益 93,708", () => {
    const s = summarize(
      [tx("buy", "2026-01-02", 1000, 1000, { fee: 1425 })],
      { "2330": quote() },
      DEFAULT_FEE_SETTINGS,
    );
    expect(s).toMatchObject({ marketValue: 1_100_000, cost: 1_001_425, unrealized: 93_708, realized: 0 });
    expect(s.returnPct).toBeCloseTo(9.357, 3);
    expect(s.holdings[0]).toMatchObject({ name: "台積電", weight: 100, avgCost: 1001.425 });
    expect(s.dayChange).toBe(10_000);
    expect(s.priceDate).toBe("2026-12-28");
  });

  it("債券 ETF 不扣證交稅", () => {
    const code = "00679B";
    const s = summarize(
      [tx("buy", "2026-01-02", 10_000, 25, { code })],
      { [code]: quote({ code, kind: "etf", close: 26 }) },
      { fee_discount: 1, min_fee: 20 },
    );
    expect(s.unrealized).toBe(260_000 - 370 - 250_000);
  });

  it("當日損益：當天買進從成交價起算、賣出算到成交價、已全部賣出也計入", () => {
    // 前一日收盤 100、今天收盤 110
    const q = { "2330": quote({ close: 110, change: 10 }) };
    const day = "2026-12-28";
    const held = tx("buy", "2026-12-01", 1000, 90);
    expect(summarize([held], q, DEFAULT_FEE_SETTINGS).dayChange).toBe(10_000);
    expect(summarize([held, tx("buy", day, 1000, 105)], q, DEFAULT_FEE_SETTINGS).dayChange).toBe(15_000);
    expect(summarize([held, tx("sell", day, 1000, 108)], q, DEFAULT_FEE_SETTINGS).dayChange).toBe(8_000);
    // 收盤價還沒更新到今天的交易：不計入
    expect(summarize([held, tx("buy", "2026-12-29", 1000, 200)], q, DEFAULT_FEE_SETTINGS).dayChange).toBe(
      10_000,
    );
  });

  it("當日損益不加總日期較舊的報價", () => {
    const s = summarize(
      [tx("buy", "2026-12-01", 1000, 90), tx("buy", "2026-12-01", 1000, 10, { code: "00999" })],
      {
        "2330": quote({ close: 110, change: 10 }),
        "00999": quote({ code: "00999", kind: "etf", close: 12, change: 2, price_date: "2026-12-24" }),
      },
      DEFAULT_FEE_SETTINGS,
    );
    expect(s.dayChange).toBe(10_000);
  });

  it("沒有收盤價（下市）：不計入市值與成本，並回報檔數", () => {
    const s = summarize(
      [tx("buy", "2026-01-02", 1000, 1000), tx("buy", "2026-01-02", 1000, 5, { code: "9999" })],
      { "2330": quote(), "9999": quote({ code: "9999", name: "已下市", close: null, price_date: null }) },
      DEFAULT_FEE_SETTINGS,
    );
    expect(s.unpriced).toBe(1);
    expect(s.cost).toBe(1_000_000);
    expect(s.holdings.map((h) => h.code)).toEqual(["2330", "9999"]);
    expect(s.holdings[1]).toMatchObject({ marketValue: null, unrealized: null, weight: null });
  });

  it("沒有交易", () => {
    expect(summarize([], {}, DEFAULT_FEE_SETTINGS)).toMatchObject({
      holdings: [],
      marketValue: 0,
      returnPct: null,
      priceDate: null,
    });
  });
});

describe("驗證", () => {
  const input = {
    code: "2330",
    side: "buy" as const,
    trade_date: "2026-12-28",
    shares: 1000,
    price: 100,
    fee: 0,
    tax: 0,
    note: "",
  };
  const check = (over: object) => validateTransaction({ ...input, ...over }, "2026-12-28");
  it("交易欄位", () => {
    expect(check({})).toBeNull();
    expect(check({ price: 0 })).toBeNull();
    expect(check({ code: "" })).toBe("請選擇股票");
    expect(check({ trade_date: "2026-12-29" })).toBe("成交日期不能是未來");
    expect(check({ trade_date: "" })).toBe("請輸入成交日期");
    expect(check({ shares: 1.5 })).toMatch(/股數/);
    expect(check({ shares: NaN })).toMatch(/股數/);
    expect(check({ price: NaN })).toMatch(/成交價/);
    expect(check({ side: "sell", price: 0 })).toMatch(/大於 0/);
    expect(check({ fee: -1 })).toMatch(/手續費/);
    expect(check({ note: "x".repeat(101) })).toMatch(/備註/);
  });
  it("手續費設定", () => {
    expect(validateSettings({ fee_discount: 0.28, min_fee: 1 })).toBeNull();
    expect(validateSettings({ fee_discount: 1.1, min_fee: 1 })).toMatch(/折扣/);
    expect(validateSettings({ fee_discount: 1, min_fee: 1.5 })).toMatch(/最低手續費/);
  });
});
