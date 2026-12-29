import { describe, expect, it } from "vitest";

import { buildLedger, summarize } from "./compute";
import { estimateCash, estimateStock, isComplete, sharesHeldBefore, suggestDividends } from "./dividends";
import { DEFAULT_FEE_SETTINGS } from "./fees";
import type { Dividend, ExEvent, Quote, Transaction } from "./types";
import { oversellMessage, validateDividend } from "./validate";

let seq = 0;
const tx = (side: "buy" | "sell", trade_date: string, shares: number, price: number, code = "2330") => {
  seq += 1;
  const t: Transaction = {
    id: `t${seq}`,
    code,
    side,
    trade_date,
    shares,
    price,
    fee: 0,
    tax: 0,
    note: "",
    created_at: `${seq}`,
  };
  return t;
};
const div = (ex_date: string, shares: number, cash: number, stock_shares = 0, code = "2330"): Dividend => {
  seq += 1;
  return { id: `d${seq}`, code, ex_date, shares, cash, stock_shares, note: "" };
};
const ex = (trade_date: string, cash: number | null, stock: number | null = 0, code = "2330"): ExEvent => ({
  code,
  trade_date,
  cash_dividend: cash,
  stock_per_1000: stock,
});
const quote = (over: Partial<Quote> = {}): Record<string, Quote> => ({
  "2330": {
    code: "2330",
    name: "台積電",
    kind: "stock",
    close: 110,
    change: 1,
    price_date: "2026-12-28",
    ...over,
  },
});
const TODAY = "2026-12-29";

describe("試算", () => {
  it("未滿 1 元、1 股捨去，且不受浮點誤差影響", () => {
    expect(estimateCash(1000, 4.799459)).toBe(4799);
    expect(estimateCash(3, 0.1)).toBe(0);
    expect(estimateCash(100, 0.29)).toBe(29); // 28.999999999999996
    expect(estimateStock(1000, 34.969)).toBe(34);
    expect(estimateStock(3000, 67)).toBe(201);
  });
});

describe("suggestDividends", () => {
  it("除權息日前一天持有的才算；當天買進、已全部賣出的不算", () => {
    const list = [
      tx("buy", "2026-03-16", 1000, 100),
      tx("buy", "2026-03-17", 500, 100), // 除息日當天買
      tx("sell", "2026-06-10", 1500, 100),
    ];
    const events = [ex("2026-03-17", 6), ex("2026-06-11", 7), ex("2027-01-05", 9)];
    const s = suggestDividends(list, [], events, TODAY);
    expect(s).toMatchObject([{ ex_date: "2026-03-17", shares: 1000, cash: 6000, stock_shares: 0 }]);
  });

  it("除息日當天賣出仍可領；買進前的除息不算", () => {
    const list = [tx("buy", "2026-03-01", 1000, 100), tx("sell", "2026-03-17", 1000, 100)];
    const s = suggestDividends(list, [], [ex("2026-02-01", 5), ex("2026-03-17", 6)], TODAY);
    expect(s.map((x) => x.cash)).toEqual([6000]);
  });

  it("還沒確認的配股會算進後面的持股；新的在前", () => {
    const events = [ex("2025-08-01", 1, 100), ex("2026-08-01", 1, 0)];
    const s = suggestDividends([tx("buy", "2025-01-02", 1000, 100)], [], events, TODAY);
    expect(s.map((x) => [x.ex_date, x.shares, x.cash, x.stock_shares])).toEqual([
      ["2026-08-01", 1100, 1100, 0],
      ["2025-08-01", 1000, 1000, 100],
    ]);
  });

  it("已入帳或略過的不再提示；只有現金增資的不提示", () => {
    const list = [tx("buy", "2025-01-02", 1000, 100)];
    const events = [ex("2025-08-01", 1), ex("2025-11-01", 2), ex("2026-02-01", 0, 0)];
    const done = [div("2025-08-01", 1000, 990), div("2025-11-01", 1000, 0)];
    expect(suggestDividends(list, done, events, TODAY)).toEqual([]);
  });

  it("用 0 元買進記錄過配股：不重複計算", () => {
    const list = [tx("buy", "2025-01-02", 1000, 100), tx("buy", "2025-09-20", 100, 0)];
    const [s] = suggestDividends(list, [], [ex("2025-08-01", 1, 100)], TODAY);
    expect(s).toMatchObject({ cash: 1000, stock_shares: 0, giftRecorded: true });
    expect(suggestDividends(list, [], [ex("2025-08-01", 0, 100)], TODAY)).toEqual([]);
  });

  it("官方明細還沒取得：列出但不能直接入帳", () => {
    const [s] = suggestDividends(
      [tx("buy", "2025-01-02", 1000, 100)],
      [],
      [ex("2025-08-01", null, null)],
      TODAY,
    );
    expect(s).toMatchObject({ cash: null, stock_shares: null });
    expect(isComplete(s!)).toBe(false);
  });

  it("sharesHeldBefore 與 buildLedger 的持股一致", () => {
    const list = [
      tx("buy", "2026-01-02", 1000, 10),
      tx("sell", "2026-02-02", 300, 10),
      tx("buy", "2026-05-01", 9, 10),
    ];
    const dividends = [div("2026-01-10", 1000, 0, 50), div("2026-05-01", 750, 100)];
    expect(sharesHeldBefore(list, dividends, "2330", "2026-05-01")).toBe(750);
    expect(buildLedger(list, dividends).heldByDividend.get(dividends[1]!.id)).toBe(750);
  });
});

describe("損益", () => {
  it("現金股利不影響均價；含息報酬率與總損益加上股利", () => {
    const s = summarize([tx("buy", "2026-01-02", 1000, 100)], quote(), DEFAULT_FEE_SETTINGS, [
      div("2026-03-17", 1000, 6000),
    ]);
    // 110,000 − 156 − 330 − 100,000 = 9,514
    expect(s).toMatchObject({ unrealized: 9514, dividends: 6000, totalProfit: 15_514, cost: 100_000 });
    expect(s.holdings[0]).toMatchObject({ avgCost: 100, dividends: 6000 });
    expect(s.holdings[0]!.returnPct).toBeCloseTo(9.514, 6);
    expect(s.holdings[0]!.totalReturnPct).toBeCloseTo(15.514, 6);
  });

  it("部分賣出後，目前持股的股利依比例減少；總額不變", () => {
    const s = summarize(
      [tx("buy", "2026-01-02", 1000, 100), tx("sell", "2026-06-01", 250, 100)],
      quote(),
      DEFAULT_FEE_SETTINGS,
      [div("2026-03-17", 1000, 6000)],
    );
    expect(s.dividends).toBe(6000);
    expect(s.holdings[0]!.dividends).toBe(4500);
  });

  it("全部賣出後再買，不帶入以前的股利", () => {
    const s = summarize(
      [
        tx("buy", "2026-01-02", 1000, 100),
        tx("sell", "2026-06-01", 1000, 100),
        tx("buy", "2026-07-01", 10, 100),
      ],
      quote(),
      DEFAULT_FEE_SETTINGS,
      [div("2026-03-17", 1000, 6000)],
    );
    expect(s.holdings[0]!.dividends).toBe(0);
    expect(s.totalProfit).toBeCloseTo(s.unrealized + 6000, 6);
  });

  it("配股：股數增加、成本不變；之後賣出不算賣超", () => {
    const list = [tx("buy", "2026-01-02", 1000, 110), tx("sell", "2026-09-01", 1100, 105)];
    expect(oversellMessage(list)).toMatch(/只持有 1,000 股/);
    const dividends = [div("2026-08-01", 1000, 0, 100)];
    expect(oversellMessage(list, dividends)).toBeNull();
    expect(buildLedger(list, dividends).positions.get("2330")).toMatchObject({
      shares: 0,
      cost: 0,
      realized: 5500,
    });
    const held = summarize(list.slice(0, 1), quote(), DEFAULT_FEE_SETTINGS, dividends);
    expect(held.holdings[0]).toMatchObject({ shares: 1100, avgCost: 100 });
  });

  it("除權日的當日損益以參考價計算，配股不會被當成獲利", () => {
    // 前收 110、配股 10% → 參考價 100；收盤 101 → 1,100 股 × 1 元
    const q = quote({ close: 101, change: 1, price_date: "2026-08-03" });
    const list = [tx("buy", "2026-01-02", 1000, 90)];
    expect(summarize(list, q, DEFAULT_FEE_SETTINGS, [div("2026-08-03", 1000, 0, 100)]).dayChange).toBe(1100);
  });
});

describe("validateDividend", () => {
  const input = { code: "2330", ex_date: "2026-03-17", shares: 1000, cash: 6000, stock_shares: 0, note: "" };
  it.each([
    [{}, null],
    [{ cash: 0 }, null], // 略過
    [{ code: "" }, "請選擇股票"],
    [{ ex_date: "" }, "請輸入除權息日"],
    [{ ex_date: "2026-12-30" }, "除權息日不能是未來"],
    [{ cash: NaN }, "現金股利請輸入 0 以上的整數"],
    [{ stock_shares: 1.5 }, "配股請輸入 0 以上的整數"],
  ])("%j → %s", (over, message) => {
    expect(validateDividend({ ...input, ...over }, TODAY)).toBe(message);
  });
});
