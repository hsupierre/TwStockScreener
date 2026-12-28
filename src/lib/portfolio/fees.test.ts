import { describe, expect, it } from "vitest";

import { commission, DEFAULT_FEE_SETTINGS, estimateCosts, taxRate, tradeAmount } from "./fees";

describe("tradeAmount", () => {
  it("未滿 1 元捨去，且不受浮點誤差影響", () => {
    expect(tradeAmount(88.85, 33)).toBe(2932); // 2932.05
    expect(tradeAmount(88.85, 100)).toBe(8885);
    expect(tradeAmount(1.15, 100)).toBe(115); // 1.15 * 100 = 114.99999999999999
    expect(tradeAmount(0.29, 100)).toBe(29); // 28.999999999999996
  });
});

describe("commission", () => {
  it("0.1425%，捨去到元", () => {
    expect(commission(1_000_000, DEFAULT_FEE_SETTINGS)).toBe(1425);
    expect(commission(1_100_000, DEFAULT_FEE_SETTINGS)).toBe(1567); // 1567.5
  });
  it("折扣與最低手續費", () => {
    expect(commission(1_000_000, { fee_discount: 0.28, min_fee: 20 })).toBe(399);
    expect(commission(5_000, DEFAULT_FEE_SETTINGS)).toBe(20);
    expect(commission(5_000, { fee_discount: 1, min_fee: 1 })).toBe(7);
  });
  it("0 元取得（配股）不收手續費", () => {
    expect(commission(0, DEFAULT_FEE_SETTINGS)).toBe(0);
  });
});

describe("taxRate", () => {
  it.each([
    ["2330", "stock", "2026-12-28", 0.003],
    ["0050", "etf", "2026-12-28", 0.001],
    ["00400A", "etf", "2026-12-28", 0.001],
    ["00631L", "etf", "2026-12-28", 0.001],
    ["00679B", "etf", "2026-12-28", 0],
    ["00679B", "etf", "2036-12-31", 0],
    ["00679B", "etf", "2037-01-01", 0.001],
    ["00982D", "etf", "2026-12-31", 0.001],
    ["00982D", "etf", "2027-01-01", 0],
  ] as const)("%s（%s）在 %s 賣出 → %d", (code, kind, date, rate) => {
    expect(taxRate(code, kind, date)).toBe(rate);
  });
});

describe("estimateCosts", () => {
  const trade = {
    code: "2330",
    kind: "stock",
    trade_date: "2026-12-28",
    price: 1100,
    shares: 1000,
  } as const;
  it("賣出才有證交稅", () => {
    expect(estimateCosts({ ...trade, side: "buy" }, DEFAULT_FEE_SETTINGS)).toEqual({
      amount: 1_100_000,
      fee: 1567,
      tax: 0,
    });
    expect(estimateCosts({ ...trade, side: "sell" }, DEFAULT_FEE_SETTINGS)).toEqual({
      amount: 1_100_000,
      fee: 1567,
      tax: 3300,
    });
  });
});
