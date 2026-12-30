import { describe, expect, it } from "vitest";

import { summarize } from "./compute";
import type { ParsedTrade } from "./csv";
import { type ImportContext, planImport } from "./import-plan";
import type { Transaction } from "./types";

const SECURITIES = [
  { code: "2330", name: "台積電", kind: "stock" },
  { code: "6208", name: "日揚", kind: "stock" },
  { code: "006208", name: "富邦台50", kind: "etf" },
  { code: "0050", name: "元大台灣50", kind: "etf" },
  { code: "00632R", name: "元大台灣50反1", kind: "etf" },
] as const;
const trade = (over: Partial<ParsedTrade> = {}): ParsedTrade => ({
  line: 2,
  code: "2330",
  name: "",
  side: "buy",
  trade_date: "2026-01-05",
  shares: 1000,
  price: 100,
  fee: 10,
  tax: null,
  note: "",
  ...over,
});
const owned = (over: Partial<Transaction> = {}): Transaction => ({
  id: "x",
  created_at: "2026-01-05T00:00:00Z",
  code: "2330",
  side: "buy",
  trade_date: "2026-01-05",
  shares: 1000,
  price: 100,
  fee: 99,
  tax: 0,
  note: "",
  ...over,
});
const context = (trades: ParsedTrade[], over: Partial<ImportContext> = {}): ImportContext => ({
  trades,
  errors: [],
  securities: SECURITIES,
  splits: [],
  existing: [],
  dividends: [],
  settings: { fee_discount: 1, min_fee: 20 },
  today: "2026-12-30",
  ...over,
});
const brief = (p: ReturnType<typeof planImport>) =>
  p.items.map(({ input: t }) => `${t.trade_date} ${t.code} ${t.side} ${t.shares}`);

describe("planImport", () => {
  it("補回 Excel 去掉的 0；代號有兩種可能時以名稱為準；也可以只有名稱", () => {
    const plan = planImport(
      context([
        trade({ code: "50" }),
        trade({ code: "6208", name: "富邦台50" }),
        trade({ code: "6208" }),
        trade({ code: "", name: "台積電" }),
        trade({ code: "9999", line: 9 }),
      ]),
    );
    expect(plan.items.map((i) => i.input.code).sort()).toEqual(["0050", "006208", "2330", "6208"]);
    expect(plan.errors).toEqual([{ line: 9, message: expect.stringContaining("找不到「9999」") }]);
  });

  it("沒有費用時試算；買進不記證交稅；檔案的 0 元手續費保留", () => {
    const { items } = planImport(
      context([
        trade({ fee: null, tax: 5 }),
        trade({ side: "sell", trade_date: "2026-01-06", fee: 0, tax: null }),
      ]),
    );
    expect(items).toMatchObject([
      { estimated: true, input: { fee: 142, tax: 0 } },
      { estimated: true, input: { fee: 0, tax: 300 } },
    ]);
  });

  it("和現有交易相同的預設略過；同一檔案裡兩筆一樣的，只略過已有的筆數", () => {
    const ctx = context([trade(), trade({ line: 3 })], { existing: [owned()] });
    expect(planImport(ctx)).toMatchObject({ duplicates: 1, items: [{ line: 3 }] });
    expect(planImport(ctx, true).items).toHaveLength(2);
  });

  it("同一天的順序：檔案由新到舊時反過來；先賣後買也能處理", () => {
    const day = "2026-01-07";
    const newestFirst = [
      trade({ trade_date: day, side: "sell", shares: 300 }),
      trade({ trade_date: day, shares: 200 }),
      trade({ trade_date: "2026-01-05", shares: 100 }),
    ];
    expect(brief(planImport(context(newestFirst)))).toEqual([
      "2026-01-05 2330 buy 100",
      "2026-01-07 2330 buy 200",
      "2026-01-07 2330 sell 300",
    ]);
    const sellFirst = [trade({ side: "sell" }), trade()];
    expect(brief(planImport(context(sellFirst)))).toEqual([
      "2026-01-05 2330 buy 1000",
      "2026-01-05 2330 sell 1000",
    ]);
  });

  it("賣超的股票整檔不匯入，其他照常；現有的買進會一起計算", () => {
    const trades = [
      trade({ line: 2, trade_date: "2026-02-01", side: "sell", shares: 1500 }),
      trade({ line: 3, trade_date: "2026-02-02", shares: 100 }),
      trade({ line: 4, code: "0050" }),
    ];
    const plan = planImport(context(trades));
    expect(brief(plan)).toEqual(["2026-01-05 0050 buy 1000"]);
    expect(plan.errors).toEqual([
      { line: 2, message: expect.stringContaining("台積電（共 2 筆）：2330 在 2026-02-01 只持有 0 股") },
    ]);
    expect(planImport(context(trades, { existing: [owned({ shares: 1500 })] })).errors).toEqual([]);
  });
});

describe("ETF 分割", () => {
  const splits = [{ code: "0050", date: "2025-06-18", ratio: 4 }];
  const before = trade({ code: "0050", trade_date: "2025-01-02", shares: 1005, price: 190, fee: 0 });
  const after = trade({
    code: "0050",
    trade_date: "2025-07-01",
    side: "sell",
    shares: 4020,
    price: 50,
    fee: 0,
    tax: 0,
  });

  it("分割前持有的補上 0 元買進，分割後的賣出才不會變成賣超", () => {
    const plan = planImport(context([before, after], { splits }));
    expect(plan.errors).toEqual([]);
    expect(plan.items[1]).toMatchObject({
      line: null,
      input: { trade_date: "2025-06-18", shares: 3015, price: 0, fee: 0 },
    });
    expect(plan.notices).toEqual([expect.stringContaining("1 拆 4")]);
    const txs = plan.items.map((i, n) => ({ ...i.input, id: `${n}`, created_at: `${n}` }));
    expect(summarize(txs, {}, { fee_discount: 1, min_fee: 20 }, []).realized).toBe(4020 * 50 - 1005 * 190);
  });

  it("使用者已經記錄過分割（日期相近的 0 元買進）、或分割後才買的，不重複補", () => {
    const recorded = owned({ code: "0050", trade_date: "2025-06-20", shares: 3015, price: 0, fee: 0 });
    expect(planImport(context([before], { splits, existing: [recorded] })).items).toHaveLength(1);
    expect(planImport(context([trade({ code: "0050" })], { splits })).items).toHaveLength(1);
  });

  it("反分割無法用買進表示，只提醒", () => {
    const plan = planImport(
      context([trade({ code: "00632R", trade_date: "2024-01-02" })], {
        splits: [{ code: "00632R", date: "2024-12-11", ratio: 1 / 7 }],
      }),
    );
    expect(plan.items).toHaveLength(1);
    expect(plan.notices).toEqual([expect.stringContaining("反分割")]);
  });
});
