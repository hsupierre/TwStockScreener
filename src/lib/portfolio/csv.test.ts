import { describe, expect, it } from "vitest";

import { parseDate, parseTransactions, templateCsv, transactionsCsv } from "./csv";
import type { Transaction } from "./types";

const parse = (text: string) => {
  const r = parseTransactions(text);
  if (!r.ok) throw new Error(r.message);
  return r;
};

describe("parseDate", () => {
  it.each([
    ["2026/1/5", "2026-01-05"],
    ["2026-01-05 09:30:00", "2026-01-05"],
    ["20260105", "2026-01-05"],
    ["115/01/05", "2026-01-05"],
    ["1150105", "2026-01-05"],
    ["民國99年1月5日", "2010-01-05"],
    ["2026/02/30", null],
    ["01/05/2026", null],
    ["合計", null],
  ])("%s → %s", (text, expected) => {
    expect(parseDate(text)).toBe(expected);
  });
});

describe("parseTransactions", () => {
  it("券商格式：前面有說明列、千分位、民國年、代號與名稱同欄、現股與買賣分兩欄", () => {
    const { trades, errors } = parse(
      [
        "帳號：123,,,",
        "成交日期,股票名稱,交易類別,買賣別,成交股數,成交單價,手續費（元）,交易稅,應收付金額",
        '115/01/05,台積電(2330),現股,買,"1,000","1,500.00","2,137",0,"-1,502,137"',
        "115/01/06,2330 台積電,現股,賣,500,1600,-1140,2400,796460",
        "115/01/07,2330 台積電,融資,買,1000,1600,1,0,1",
        "合計,,,,,,,,",
      ].join("\r\n"),
    );
    expect(trades).toEqual([
      {
        line: 3,
        code: "2330",
        name: "台積電",
        side: "buy",
        trade_date: "2026-01-05",
        shares: 1000,
        price: 1500,
        fee: 2137,
        tax: 0,
        note: "",
      },
      {
        line: 4,
        code: "2330",
        name: "台積電",
        side: "sell",
        trade_date: "2026-01-06",
        shares: 500,
        price: 1600,
        fee: 1140,
        tax: 2400,
        note: "",
      },
    ]);
    expect(errors).toEqual([
      { line: 5, message: "2330：不支援融資融券（融資 買）" },
      { line: 6, message: "看不懂成交日期「合計」" },
    ]);
  });

  it("從 Excel 貼上（Tab 分隔）、張數換算、沒有費用欄", () => {
    const { trades } = parse(
      "日期\t代號\t買賣\t數量(張)\t價格\n2026/1/5\t50\tB\t2\t95.5\n2026/1/6\t0050.TW\tSell\t0.5\t96",
    );
    expect(trades).toMatchObject([
      { code: "50", side: "buy", shares: 2000, fee: null, tax: null },
      { code: "0050", side: "sell", shares: 500 },
    ]);
  });

  it("看不懂的列說明原因，不影響其他列", () => {
    const { trades, errors } = parse(
      "日期,代號,買賣,股數,成交價\n2026/1/5,2330,配息,1,1\n2026/1/5,2330,買,abc,1\n2026/1/5,2330,買,1,\n2026/1/5,2330,買,1,1",
    );
    expect(trades).toHaveLength(1);
    expect(errors.map((e) => e.message)).toEqual([
      "2330：看不懂買賣別「配息」",
      "2330：看不懂股數",
      "2330：看不懂成交價",
    ]);
  });

  it("缺少欄位、空檔案、只有標題", () => {
    expect(parseTransactions(" ")).toEqual({ ok: false, message: "沒有內容" });
    expect(parseTransactions("日期,代號,買賣,股數\n1,2,3,4")).toMatchObject({
      message: expect.stringContaining("找不到這些欄位：成交價"),
    });
    expect(parseTransactions("a,b\n1,2")).toMatchObject({
      message: expect.stringContaining("找不到欄位名稱"),
    });
    expect(parseTransactions("日期,代號,買賣,股數,成交價")).toMatchObject({
      message: "只有標題列，沒有交易",
    });
  });
});

describe("匯出", () => {
  it("匯出的檔案可以原樣匯入；備註不會被當成公式", () => {
    const base = { code: "0050", tax: 0, price: 95.1234, shares: 10, fee: 1, created_at: "1" };
    const text = transactionsCsv(
      [
        { ...base, id: "2", side: "sell", trade_date: "2026-01-06", note: "=1+1", tax: 3 } as Transaction,
        { ...base, id: "1", side: "buy", trade_date: "2026-01-05", note: "a,b" } as Transaction,
      ],
      () => "元大台灣50",
    );
    expect(text).toContain("'=1+1");
    expect(parse(text).trades).toMatchObject([
      {
        code: "0050",
        name: "元大台灣50",
        side: "buy",
        trade_date: "2026-01-05",
        price: 95.1234,
        fee: 1,
        tax: 0,
        note: "a,b",
      },
      { side: "sell", tax: 3, note: "=1+1" },
    ]);
  });

  it("範本本身可以匯入", () => {
    expect(parse(templateCsv())).toMatchObject({
      errors: [],
      trades: [{ fee: 2137 }, { fee: null, tax: null }],
    });
  });
});
