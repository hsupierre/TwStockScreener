import { describe, expect, it } from "vitest";

import { availableRanges, buildHistory, type HistoryPoint, sliceHistory } from "./history";
import type { Dividend, Transaction } from "./types";

const DAYS = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"];
const bench = DAYS.map((date, i) => ({ date, close: 100 + i }));
const series = (code: string, closes: number[], dates = DAYS) => ({ code, dates, closes });
let seq = 0;
const tx = (over: Partial<Transaction>): Transaction => ({
  id: `t${++seq}`,
  created_at: `${seq}`.padStart(6, "0"),
  code: "2330",
  side: "buy",
  trade_date: "2026-11-01",
  shares: 100,
  price: 10,
  fee: 0,
  tax: 0,
  note: "",
  ...over,
});
const dividend = (over: Partial<Dividend>): Dividend => ({
  id: "d",
  code: "2330",
  ex_date: "2026-12-03",
  shares: 100,
  cash: 0,
  stock_shares: 0,
  note: "",
  ...over,
});
const growths = (points: readonly HistoryPoint[]) => points.map((p) => Number(p.growth.toFixed(4)));

describe("buildHistory", () => {
  it("從有股價的第一天開始；報酬率等於股價變化，成本不變", () => {
    const { points } = buildHistory([tx({})], [], [series("2330", [20, 22, 22, 11])], bench);
    expect(points.map((p) => p.value)).toEqual([2000, 2200, 2200, 1100]);
    expect(points.map((p) => p.cost)).toEqual([1000, 1000, 1000, 1000]);
    expect(growths(points)).toEqual([1, 1.1, 1.1, 0.55]);
    expect(points.map((p) => p.benchmark)).toEqual([100, 101, 102, 103]);
  });

  it("加碼、部分賣出、全部出清都不影響報酬率", () => {
    const { points } = buildHistory(
      [
        tx({}),
        tx({ trade_date: "2026-12-02", shares: 900, price: 22 }),
        tx({ trade_date: "2026-12-03", side: "sell", shares: 500, price: 22 }),
        tx({ trade_date: "2026-12-04", side: "sell", shares: 500, price: 33 }),
      ],
      [],
      [series("2330", [20, 22, 22, 33])],
      bench,
    );
    expect(points.map((p) => p.value)).toEqual([2000, 22000, 11000, 0]);
    // 12/2：(22,000) ÷ (2,000 + 19,800)；當天加碼的錢當天沒有漲跌
    expect(growths(points)).toEqual([1, 1.0092, 1.0092, 1.5138]);
  });

  it("手續費與稅會降低報酬率；空手期間報酬率不變", () => {
    const { points } = buildHistory(
      [
        tx({}),
        tx({ trade_date: "2026-12-02", side: "sell", price: 20, fee: 10, tax: 10 }),
        tx({ trade_date: "2026-12-04", price: 20 }),
      ],
      [],
      [series("2330", [20, 20, 40, 20])],
      bench,
    );
    expect(growths(points)).toEqual([1, 0.99, 0.99, 0.99]);
  });

  it("除息與配股：入帳後報酬率不會因為股價下跌而降低", () => {
    const cash = buildHistory([tx({})], [dividend({ cash: 200 })], [series("2330", [20, 20, 18, 18])], bench);
    expect(growths(cash.points)).toEqual([1, 1, 1, 1]);
    const stock = buildHistory(
      [tx({})],
      [dividend({ stock_shares: 100 })],
      [series("2330", [20, 20, 10, 10])],
      bench,
    );
    expect(growths(stock.points)).toEqual([1, 1, 1, 1]);
  });

  it("ETF 分割：暫停買賣期間沿用前一個收盤價，0 元買進後市值連續", () => {
    const { points } = buildHistory(
      [tx({ code: "0050" }), tx({ code: "0050", trade_date: "2026-12-04", shares: 300, price: 0 })],
      [],
      [series("0050", [200, 50], ["2026-12-01", "2026-12-04"])],
      bench,
    );
    expect(points.map((p) => p.value)).toEqual([20000, 20000, 20000, 20000]);
    expect(growths(points)).toEqual([1, 1, 1, 1]);
  });

  it("假日的交易算在下一個交易日；上市前先以成交價計算；起點晚於第一筆交易", () => {
    const { points } = buildHistory(
      [tx({ trade_date: "2026-12-02" }), tx({ code: "7777", trade_date: "2026-12-02", price: 30 })],
      [],
      [series("2330", [10, 10, 10, 10]), series("7777", [60], ["2026-12-04"])],
      bench.filter((b) => b.date !== "2026-12-02"),
    );
    expect(points.map((p) => [p.date, p.value])).toEqual([
      ["2026-12-03", 4000],
      ["2026-12-04", 7000],
    ]);
  });

  it("沒有歷史股價的不計入，仍持有的要列出；早就賣光的不列", () => {
    const gone = (code: string) => tx({ code, trade_date: "2020-01-01" });
    const { points, excluded } = buildHistory(
      [tx({}), gone("1111"), gone("2222"), { ...gone("2222"), side: "sell", trade_date: "2020-02-01" }],
      [],
      [series("2330", [10, 10, 10, 10])],
      bench,
    );
    expect(points[0]!.value).toBe(1000);
    expect(excluded).toEqual(["1111"]);
    expect(buildHistory([gone("1111")], [], [], bench)).toEqual({ points: [], excluded: ["1111"] });
  });
});

describe("期間", () => {
  const point = (date: string, growth: number, benchmark: number | null): HistoryPoint => ({
    date,
    growth,
    benchmark,
    value: 1,
    cost: 1,
  });
  const points = [
    point("2026-01-05", 1, 100),
    point("2026-08-03", 2, 150),
    point("2026-10-01", 3, 165),
    point("2026-12-30", 2.4, null),
  ];

  it("每個期間都從 0% 開始；報酬指數還沒公布時留空", () => {
    expect(
      sliceHistory(points, "6m").map((p) => [p.portfolioPct, p.benchmarkPct && Math.round(p.benchmarkPct)]),
    ).toEqual([
      [0, 0],
      [50, 10],
      [expect.closeTo(20), null],
    ]);
    expect(sliceHistory([], "all")).toEqual([]);
  });

  it("只提供比全部資料短的期間", () => {
    expect(availableRanges(points)).toEqual(["3m", "6m", "all"]);
    expect(availableRanges(points.slice(-1))).toEqual(["all"]);
  });
});
