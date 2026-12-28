import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { fake } from "@/test/fake-supabase";

import {
  deleteTransaction,
  saveSettings,
  saveTransaction,
  searchSecurities,
  usePortfolio,
} from "./portfolio";

const QUOTES = [
  { code: "2330", name: "台積電", kind: "stock", close: 1100, change: 10, price_date: "2026-12-28" },
  { code: "0050", name: "元大台灣50", kind: "etf", close: 88.85, change: 0.35, price_date: "2026-12-28" },
];
const input = {
  code: "2330",
  side: "buy" as const,
  trade_date: "2026-12-01",
  shares: 1000,
  price: 1000,
  fee: 1425,
  tax: 0,
  note: " 第一筆 ",
};

async function ready() {
  fake.session = { user: { id: "alice", user_metadata: {} } } as never;
  fake.tables.security_quotes = QUOTES.map((q) => ({ ...q }));
  const hook = renderHook(() => usePortfolio());
  await waitFor(() => expect(hook.result.current.status).toBe("ready"));
  return hook;
}

describe("我的持倉", () => {
  it("新增後補上收盤價；只看得到自己的", async () => {
    fake.tables.portfolio_transactions = [{ ...input, id: "x", user_id: "bob", created_at: "2026" }];
    const { result } = await ready();
    expect(result.current.data.transactions).toEqual([]);
    expect(await saveTransaction(null, input)).toMatchObject({ ok: true });
    await waitFor(() => expect(result.current.data.quotes["2330"]?.close).toBe(1100));
    expect(result.current.data.transactions).toMatchObject([{ code: "2330", note: "第一筆" }]);
  });

  it("擋下賣超；修改、刪除買進造成賣超也擋下", async () => {
    const { result } = await ready();
    await saveTransaction(null, input);
    const sell = { ...input, side: "sell" as const, trade_date: "2026-12-02", shares: 1001 };
    expect(await saveTransaction(null, sell)).toMatchObject({
      ok: false,
      message: expect.stringContaining("只持有 1,000 股"),
    });
    expect(await saveTransaction(null, { ...sell, shares: 600, tax: 100 })).toMatchObject({ ok: true });

    const buy = result.current.data.transactions.find((t) => t.side === "buy")!;
    expect(await saveTransaction(buy.id, { ...input, shares: 500 })).toMatchObject({ ok: false });
    expect(await saveTransaction(buy.id, { ...input, code: "0050" })).toMatchObject({ ok: false });
    expect(await deleteTransaction(buy.id)).toMatchObject({
      ok: false,
      message: expect.stringContaining("刪除後"),
    });
    expect(await saveTransaction(buy.id, { ...input, shares: 700 })).toMatchObject({ ok: true });
    expect(result.current.data.transactions).toHaveLength(2);
  });

  it("買進不儲存證交稅；資料庫錯誤時不改變畫面", async () => {
    const { result } = await ready();
    await saveTransaction(null, { ...input, tax: 99 });
    expect(result.current.data.transactions[0]!.tax).toBe(0);
    fake.nextError = { message: "limit", hint: "member_limit" };
    expect(await saveTransaction(null, input)).toEqual({ ok: false, message: "交易紀錄最多 2,000 筆" });
    expect(result.current.data.transactions).toHaveLength(1);
  });

  it("超過 1,000 筆會分頁讀取", async () => {
    fake.tables.portfolio_transactions = Array.from({ length: 1500 }, (_, i) => ({
      ...input,
      id: `id-${String(i).padStart(4, "0")}`,
      user_id: "alice",
      created_at: "2026-12-01",
    }));
    const { result } = await ready();
    expect(new Set(result.current.data.transactions.map((t) => t.id)).size).toBe(1500);
  });

  it("手續費設定：預設值、儲存、再次儲存", async () => {
    const { result } = await ready();
    expect(result.current.data.settings).toEqual({ fee_discount: 1, min_fee: 20 });
    expect(await saveSettings({ fee_discount: 0.6, min_fee: 1 })).toMatchObject({ ok: true });
    expect(await saveSettings({ fee_discount: 0.28, min_fee: 1 })).toMatchObject({ ok: true });
    await waitFor(() => expect(result.current.data.settings.fee_discount).toBe(0.28));
    expect(fake.tables.portfolio_settings).toHaveLength(1);
  });

  it("未登入不能修改", async () => {
    expect(await saveTransaction(null, input)).toMatchObject({ ok: false });
  });
});

describe("searchSecurities", () => {
  it("代號開頭或名稱包含；移除特殊字元", async () => {
    await ready();
    expect(await searchSecurities("23")).toEqual([{ code: "2330", name: "台積電", kind: "stock" }]);
    expect((await searchSecurities("台"))?.map((s) => s.code)).toEqual(["0050", "2330"]);
    expect(await searchSecurities(' "%_ ')).toEqual([]);
  });
});
