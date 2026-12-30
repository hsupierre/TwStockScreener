import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Database } from "@/types/database";

/**
 * 會員資料的 RLS：每位會員只能讀寫自己的自選股與策略。
 * 用 service_role 建立兩個測試帳號（A、B），再以各自的身分登入（Email＋密碼，只有測試使用），
 * 測試結束後刪除帳號（資料會 cascade 刪除）。
 */

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;
if (!url || !anonKey || !serviceKey) throw new Error("DB 測試需要 Supabase 環境變數（見 rls.test.ts）");

type Client = SupabaseClient<Database>;
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient<Database>(url, serviceKey, opts);
const anon = createClient<Database>(url, anonKey, opts);

// 一定存在的代號：用市值最大的兩檔
let CODE_1 = "";
let CODE_2 = "";

interface TestUser {
  id: string;
  db: Client;
}

async function createUser(label: string): Promise<TestUser> {
  const email = `rls-${label}-${randomUUID()}@example.com`;
  const password = randomUUID();
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  const db = createClient<Database>(url, anonKey, opts);
  const { error: signInError } = await db.auth.signInWithPassword({ email, password });
  if (signInError) throw new Error(`測試帳號無法登入（Email provider 需要開啟）：${signInError.message}`);
  return { id: data.user.id, db };
}

let a: TestUser;
let b: TestUser;

beforeAll(async () => {
  const { data, error } = await admin
    .from("screen_snapshot")
    .select("code")
    .order("market_cap", { ascending: false, nullsFirst: false })
    .limit(2);
  if (error || data.length < 2) throw new Error("需要已有快照資料");
  [CODE_1, CODE_2] = [data[0]!.code, data[1]!.code];
  [a, b] = await Promise.all([createUser("a"), createUser("b")]);
});

afterAll(async () => {
  await Promise.all([a, b].filter(Boolean).map((u) => admin.auth.admin.deleteUser(u.id)));
});

describe("自選股 watchlist_items", () => {
  it("可以新增、讀取、刪除自己的；user_id 自動帶入", async () => {
    const { error } = await a.db.from("watchlist_items").insert({ code: CODE_1 });
    expect(error).toBeNull();
    const { data } = await a.db.from("watchlist_items").select("user_id, code");
    expect(data).toEqual([{ user_id: a.id, code: CODE_1 }]);
  });

  it("看不到、刪不到別人的", async () => {
    const { data } = await b.db.from("watchlist_items").select("code");
    expect(data).toEqual([]);
    await b.db.from("watchlist_items").delete().eq("code", CODE_1);
    const { count } = await admin
      .from("watchlist_items")
      .select("code", { count: "exact", head: true })
      .eq("user_id", a.id);
    expect(count).toBe(1);
  });

  it("不能替別人新增（偽造 user_id）", async () => {
    const { error } = await b.db.from("watchlist_items").insert({ user_id: a.id, code: CODE_2 });
    expect(error?.code).toBe("42501"); // new row violates row-level security policy
  });

  it("同一檔重複加入會被拒絕（23505）", async () => {
    const { error } = await a.db.from("watchlist_items").insert({ code: CODE_1 });
    expect(error?.code).toBe("23505");
  });

  it("可以加入 ETF", async () => {
    expect((await a.db.from("watchlist_items").insert({ code: "0050" })).error).toBeNull();
    expect((await a.db.from("watchlist_items").delete().eq("code", "0050")).error).toBeNull();
  });

  it("不存在的代號會被拒絕", async () => {
    const { error } = await a.db.from("watchlist_items").insert({ code: "ZZZZZZ" });
    expect(error?.code).toBe("23503");
  });

  it("匿名使用者不能讀寫", async () => {
    expect((await anon.from("watchlist_items").select("code")).error?.code).toBe("42501");
    expect((await anon.from("watchlist_items").insert({ code: CODE_1 })).error?.code).toBe("42501");
  });
});

describe("我的策略 saved_screens", () => {
  let id = "";

  it("可以新增、改名；看不到別人的", async () => {
    const { data, error } = await a.db
      .from("saved_screens")
      .insert({ name: "存股", query: "dy=4~" })
      .select("id, user_id, name")
      .single();
    expect(error).toBeNull();
    expect(data).toMatchObject({ user_id: a.id, name: "存股" });
    id = data!.id;

    const renamed = await a.db.from("saved_screens").update({ name: "高殖利率" }).eq("id", id).select("name");
    expect(renamed.data).toEqual([{ name: "高殖利率" }]);

    expect((await b.db.from("saved_screens").select("id")).data).toEqual([]);
  });

  it("別人改不到、刪不到（影響 0 列）", async () => {
    const updated = await b.db.from("saved_screens").update({ name: "被竄改" }).eq("id", id).select("id");
    expect(updated.data).toEqual([]);
    await b.db.from("saved_screens").delete().eq("id", id);
    const { data } = await admin.from("saved_screens").select("name").eq("id", id).single();
    expect(data?.name).toBe("高殖利率");
  });

  it("不能把策略轉給別人（user_id 不允許更新）", async () => {
    const { error } = await a.db.from("saved_screens").update({ user_id: b.id }).eq("id", id);
    expect(error?.code).toBe("42501");
  });

  it("名稱與條件有長度限制", async () => {
    expect((await a.db.from("saved_screens").insert({ name: "  ", query: "" })).error?.code).toBe("23514");
    expect((await a.db.from("saved_screens").insert({ name: "x".repeat(41), query: "" })).error?.code).toBe(
      "23514",
    );
    expect(
      (await a.db.from("saved_screens").insert({ name: "x", query: "q".repeat(2001) })).error?.code,
    ).toBe("23514");
  });

  it("每人最多 50 個（trigger）", async () => {
    const rows = Array.from({ length: 49 }, (_, i) => ({ name: `s${i}`, query: "" }));
    expect((await b.db.from("saved_screens").insert(rows)).error).toBeNull();
    expect((await b.db.from("saved_screens").insert({ name: "第 50 個", query: "" })).error).toBeNull();
    const { error } = await b.db.from("saved_screens").insert({ name: "第 51 個", query: "" });
    expect(error?.hint).toBe("member_limit");
  });
});

describe("我的持倉 portfolio_transactions / portfolio_settings", () => {
  const buy = { side: "buy", trade_date: "2026-12-01", shares: 1000, price: 100.5, fee: 143 };
  let id = "";

  it("可以新增、修改自己的（個股與 ETF）；看不到、改不到、刪不到別人的", async () => {
    const { data, error } = await a.db
      .from("portfolio_transactions")
      .insert({ ...buy, code: CODE_1 })
      .select("id, user_id, price, tax, note")
      .single();
    expect(error).toBeNull();
    expect(data).toMatchObject({ user_id: a.id, price: 100.5, tax: 0, note: "" });
    id = data!.id;
    expect((await a.db.from("portfolio_transactions").insert({ ...buy, code: "0050" })).error).toBeNull();
    const edited = await a.db
      .from("portfolio_transactions")
      .update({ shares: 500 })
      .eq("id", id)
      .select("shares");
    expect(edited.data).toEqual([{ shares: 500 }]);

    expect((await b.db.from("portfolio_transactions").select("id")).data).toEqual([]);
    const hacked = await b.db.from("portfolio_transactions").update({ shares: 1 }).eq("id", id).select("id");
    expect(hacked.data).toEqual([]);
    await b.db.from("portfolio_transactions").delete().eq("id", id);
    const { data: row } = await admin.from("portfolio_transactions").select("shares").eq("id", id).single();
    expect(row?.shares).toBe(500);
  });

  it("不能偽造或轉移 user_id；匿名不能讀寫", async () => {
    const forged = await b.db.from("portfolio_transactions").insert({ ...buy, code: CODE_1, user_id: a.id });
    expect(forged.error?.code).toBe("42501");
    const moved = await a.db.from("portfolio_transactions").update({ user_id: b.id }).eq("id", id);
    expect(moved.error?.code).toBe("42501");
    for (const table of ["portfolio_transactions", "portfolio_settings", "etf_prices"] as const) {
      expect((await anon.from(table).select("*").limit(1)).error?.code, table).toBe("42501");
    }
    expect((await anon.from("security_quotes").select("*").limit(1)).error?.code).toBe("42501");
  });

  it("拒絕不存在的代號、未來日期與不合理的數字", async () => {
    const insert = async (over: object) =>
      (await a.db.from("portfolio_transactions").insert({ ...buy, code: CODE_1, ...over })).error?.code;
    expect(await insert({ code: "ZZZZ" })).toBe("23503");
    expect(await insert({ trade_date: "2099-01-01" })).toBe("23514");
    expect(await insert({ shares: 0 })).toBe("23514");
    expect(await insert({ price: -1 })).toBe("23514");
    expect(await insert({ side: "short" })).toBe("23514");
    expect(await insert({ note: "x".repeat(101) })).toBe("23514");
    const changed = await a.db.from("portfolio_transactions").update({ code: "ZZZZ" }).eq("id", id);
    expect(changed.error?.code).toBe("23503");
  });

  it("每人最多 2,000 筆（trigger）", async () => {
    const rows = Array.from({ length: 2000 }, () => ({ ...buy, code: CODE_1 }));
    expect((await b.db.from("portfolio_transactions").insert(rows)).error).toBeNull();
    const { error } = await b.db.from("portfolio_transactions").insert({ ...buy, code: CODE_1 });
    expect(error?.hint).toBe("member_limit");
  });

  it("手續費設定：upsert 自己的一列；看不到別人的；超出範圍被拒絕", async () => {
    const save = (fee_discount: number, min_fee: number) =>
      a.db.from("portfolio_settings").upsert({ fee_discount, min_fee }, { onConflict: "user_id" });
    expect((await save(0.6, 20)).error).toBeNull();
    expect((await save(0.28, 1)).error).toBeNull();
    const { data } = await a.db.from("portfolio_settings").select("user_id, fee_discount, min_fee");
    expect(data).toEqual([{ user_id: a.id, fee_discount: 0.28, min_fee: 1 }]);
    expect((await b.db.from("portfolio_settings").select("user_id")).data).toEqual([]);
    expect((await save(1.5, 1)).error?.code).toBe("23514");
  });

  it("security_quotes：個股與 ETF 都有收盤價；會員不能寫入 ETF", async () => {
    const { data, error } = await a.db
      .from("security_quotes")
      .select("code, kind, close, price_date")
      .in("code", [CODE_1, "0050"]);
    expect(error).toBeNull();
    expect(Object.fromEntries(data!.map((r) => [r.code, r.kind]))).toEqual({
      [CODE_1]: "stock",
      "0050": "etf",
    });
    for (const r of data!) expect(r.close, r.code!).toBeGreaterThan(0);
    expect((await a.db.from("etfs").update({ close: 1 }).eq("code", "0050")).error?.code).toBe("42501");
  });
});

describe("股利 portfolio_dividends", () => {
  // CODE_1 在 beforeAll 才取得，所以用函式
  const row = () => ({ code: CODE_1, ex_date: "2026-12-01", shares: 1000, cash: 6000, stock_shares: 0 });

  it("只能讀寫自己的；同一檔同一天只能有一筆", async () => {
    const { data, error } = await a.db
      .from("portfolio_dividends")
      .insert([row(), { ...row(), code: "0050", stock_shares: 5 }])
      .select("id, code, user_id, stock_shares");
    expect(error).toBeNull();
    expect(data!.map((r) => [r.user_id, r.stock_shares])).toEqual([
      [a.id, 0],
      [a.id, 5],
    ]);
    expect((await a.db.from("portfolio_dividends").insert(row())).error?.code).toBe("23505");
    const id = data![0]!.id;
    const edited = await a.db.from("portfolio_dividends").update({ cash: 5990 }).eq("id", id).select("cash");
    expect(edited.data).toEqual([{ cash: 5990 }]);

    expect((await b.db.from("portfolio_dividends").select("id")).data).toEqual([]);
    expect(
      (await b.db.from("portfolio_dividends").update({ cash: 1 }).eq("id", id).select("id")).data,
    ).toEqual([]);
    await b.db.from("portfolio_dividends").delete().eq("id", id);
    const { data: kept } = await admin.from("portfolio_dividends").select("cash").eq("id", id).single();
    expect(kept?.cash).toBe(5990);
    // 留一筆給「刪除帳號」測試
    expect((await b.db.from("portfolio_dividends").insert(row())).error).toBeNull();
  });

  it("拒絕偽造 user_id、改除權息日、未來日期、不存在的代號、負數；匿名不能讀", async () => {
    const insert = async (over: object) =>
      (await a.db.from("portfolio_dividends").insert({ ...row(), ex_date: "2026-11-01", ...over })).error
        ?.code;
    expect(await insert({ user_id: b.id })).toBe("42501");
    expect(await insert({ ex_date: "2099-01-01" })).toBe("23514");
    expect(await insert({ code: "ZZZZ" })).toBe("23503");
    expect(await insert({ cash: -1 })).toBe("23514");
    const moved = await a.db.from("portfolio_dividends").update({ ex_date: "2026-01-01" }).eq("code", CODE_1);
    expect(moved.error?.code).toBe("42501");
    expect((await anon.from("portfolio_dividends").select("id").limit(1)).error?.code).toBe("42501");
  });

  it("ex_rights：有現金與配股明細，也包含 ETF", async () => {
    const { data, error } = await a.db
      .from("ex_rights")
      .select("code, trade_date, cash_dividend, stock_per_1000")
      .in("code", ["2812", "00946"])
      .eq("trade_date", "2026-08-04")
      .order("code");
    expect(error).toBeNull();
    expect(data).toEqual([
      { code: "00946", trade_date: "2026-08-04", cash_dividend: 0.058, stock_per_1000: 0 },
      { code: "2812", trade_date: "2026-08-04", cash_dividend: 0.39, stock_per_1000: 67 },
    ]);
  });
});

describe("日 K 線圖 daily_prices（會員限定）", () => {
  it("匿名讀不到每日行情（daily_valuation 與 daily_prices）", async () => {
    expect((await anon.from("daily_valuation").select("code").limit(1)).error?.code).toBe("42501");
    expect((await anon.from("daily_prices").select("code").limit(1)).error?.code).toBe("42501");
  });

  it("會員讀得到；成交量與快照一樣扣除零股與鉅額交易", async () => {
    const { data, error } = await a.db
      .from("daily_prices")
      .select("trade_date, open, high, low, close, volume, trade_value")
      .eq("code", CODE_1)
      .order("trade_date", { ascending: false })
      .limit(1)
      .single();
    expect(error).toBeNull();
    expect(data!.close).not.toBeNull();

    const { data: raw } = await admin
      .from("daily_valuation")
      .select("volume, odd_volume, block_volume")
      .eq("code", CODE_1)
      .eq("trade_date", data!.trade_date!)
      .single();
    const expected = Math.max(raw!.volume! - (raw!.odd_volume ?? 0) - (raw!.block_volume ?? 0), 0);
    expect(data!.volume).toBe(expected);
  });

  it("ETF：分割前的價格與成交量換算成分割後", async () => {
    // 0053 在 2026-12-08 以 1 拆 8 恢復買賣：前一次收盤 214.75，參考價 26.84
    const { data: raw } = await admin
      .from("etf_prices")
      .select("trade_date, close, volume")
      .eq("code", "0053")
      .lt("trade_date", "2026-12-08")
      .order("trade_date", { ascending: false })
      .limit(1)
      .single();
    expect(raw!.close).toBe(214.75);
    const { data } = await a.db
      .from("daily_prices")
      .select("close, volume")
      .eq("code", "0053")
      .eq("trade_date", raw!.trade_date)
      .single();
    expect(data).toEqual({ close: 26.84, volume: raw!.volume! * 8 });
  });

  it("資產走勢：一次取得多檔歷史收盤價（沒有還原分割）；匿名不能呼叫", async () => {
    const args = { codes: ["2330", "0053", "ZZZZ"], since: "2026-11-30" };
    expect((await anon.rpc("portfolio_closes", args)).error?.code).toBe("42501");
    const { data, error } = await a.db.rpc("portfolio_closes", args);
    expect(error).toBeNull();
    expect(data!.map((r) => r.code).sort()).toEqual(["0053", "2330"]);
    for (const r of data!) {
      expect(r.dates).toHaveLength(r.closes.length);
      expect(r.dates).toEqual([...r.dates].sort());
      expect(r.dates[0]! >= args.since).toBe(true);
    }
    // 0053 在 2026-12-08 以 1 拆 8 恢復買賣，之前是分割前的價格
    expect(data!.find((r) => r.code === "0053")!.closes[0]).toBeGreaterThan(200);
  });

  it("除權息：匿名讀不到個股；會員看得到，除權息日的漲跌以參考價計算", async () => {
    expect((await anon.from("ex_rights").select("code").eq("code", "2542")).data).toEqual([]);
    // 興富發 2026-09-23 除息 4 元：參考價 41.45、收盤 39.55 → 漲跌 -1.90（交易所行情填 0）
    const { data, error } = await a.db
      .from("daily_prices")
      .select("close, change, ex_kind, ex_value, ex_reference_price")
      .eq("code", "2542")
      .eq("trade_date", "2026-09-23")
      .single();
    expect(error).toBeNull();
    expect(data).toEqual({
      close: 39.55,
      change: -1.9,
      ex_kind: "息",
      ex_value: 4,
      ex_reference_price: 41.45,
    });
  });

  it("會員不能寫入每日行情", async () => {
    const { error } = await a.db
      .from("daily_valuation")
      .update({ close: 1 })
      .eq("code", CODE_1)
      .eq("trade_date", "2026-10-30");
    expect(error?.code).toBe("42501");
  });
});

describe("刪除帳號 delete_my_account()", () => {
  it("匿名不能呼叫", async () => {
    const { error } = await anon.rpc("delete_my_account");
    expect(error?.code).toBe("42501");
  });

  it("只刪除自己，資料一併刪除", async () => {
    const { error } = await b.db.rpc("delete_my_account");
    expect(error).toBeNull();

    const gone = await admin.auth.admin.getUserById(b.id);
    expect(gone.data.user).toBeNull();
    const { count } = await admin
      .from("saved_screens")
      .select("id", { count: "exact", head: true })
      .eq("user_id", b.id);
    expect(count).toBe(0);
    const trades = await admin
      .from("portfolio_transactions")
      .select("id", { count: "exact", head: true })
      .eq("user_id", b.id);
    expect(trades.count).toBe(0);
    const received = await admin
      .from("portfolio_dividends")
      .select("id", { count: "exact", head: true })
      .eq("user_id", b.id);
    expect(received.count).toBe(0);

    // A 不受影響
    expect((await admin.auth.admin.getUserById(a.id)).data.user?.id).toBe(a.id);
    expect((await a.db.from("watchlist_items").select("code")).data).toHaveLength(1);
  });
});
