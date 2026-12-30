import { describe, expect, it } from "vitest";

import { distributionYears, etfCategory, type EtfRow, filterEtfs, sortEtfs, splitLabel } from "./etf";

const row = (code: string, name: string, over: Partial<EtfRow> = {}): EtfRow => ({
  code,
  name,
  market: "twse",
  close: 10,
  change: 0,
  changePct: 0,
  tradeDate: "2026-12-30",
  volume: 1000,
  tradeValue: 1000,
  cash12m: 0,
  payments12m: 0,
  dividendYield: 0,
  ...over,
});

describe("分類、篩選與排序", () => {
  const rows = [
    row("0050", "元大台灣50", { tradeValue: 300 }),
    row("00679B", "元大美債20年", { tradeValue: null }),
    row("00631L", "元大台灣50正2", { tradeValue: 500 }),
  ];

  it.each([
    ["0050", "stock"],
    ["00878", "stock"],
    ["00981A", "active"],
    ["00679B", "bond"],
    ["00982D", "bond"],
    ["00631L", "leveraged"],
    ["00632R", "leveraged"],
    ["00635U", "futures"],
    ["00981T", "balanced"],
  ])("%s → %s", (code, category) => {
    expect(etfCategory(code)).toBe(category);
  });

  it("代號從開頭比對、名稱包含即可，英文不分大小寫；可以再加類型", () => {
    const codes = (q: string, type: Parameters<typeof filterEtfs>[2] = null) =>
      filterEtfs(rows, q, type).map((r) => r.code);
    expect(codes(" 0050 ")).toEqual(["0050"]);
    expect(codes("00631l")).toEqual(["00631L"]);
    expect(codes("台灣50")).toEqual(["0050", "00631L"]);
    expect(codes("台灣50", "leveraged")).toEqual(["00631L"]);
  });

  it("排序：沒有值的永遠在最後", () => {
    const codes = (desc: boolean) => sortEtfs(rows, { key: "tradeValue", desc }).map((r) => r.code);
    expect(codes(true)).toEqual(["00631L", "0050", "00679B"]);
    expect(codes(false)).toEqual(["0050", "00631L", "00679B"]);
  });
});

describe("配息", () => {
  it("年度合計：分割前的配息換算成分割後，分割當天及之後的不變", () => {
    const splits = [
      { date: "2025-06-18", ratio: 4 },
      { date: "2026-03-01", ratio: 0.5 },
    ];
    const dist = (date: string, cash: number) => ({ date, cash, prevClose: 100 });
    expect(
      distributionYears(
        [dist("2026-07-21", 1), dist("2025-07-21", 0.36), dist("2025-06-18", 0.5), dist("2025-01-17", 2.7)],
        splits,
      ),
    ).toEqual([
      { year: 2026, cash: 1, payments: 1 },
      { year: 2025, cash: 3.07, payments: 3 }, // 0.36/0.5 + 0.5/0.5 + 2.7/(4×0.5)
    ]);
  });

  it("分割說明", () => {
    expect(splitLabel(4)).toBe("1 拆 4");
    expect(splitLabel(0.16666667)).toBe("6 合 1");
  });
});
