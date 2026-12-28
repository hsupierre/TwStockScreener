"use client";

import { DEFAULT_FEE_SETTINGS } from "@/lib/portfolio/fees";
import type {
  FeeSettings,
  Quote,
  Security,
  SecurityKind,
  Side,
  Transaction,
  TransactionInput,
} from "@/lib/portfolio/types";
import { oversellMessage, validateSettings, validateTransaction } from "@/lib/portfolio/validate";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

import { createMemberResource, type ResourceState } from "./resource";
import type { MutationResult } from "./screens";
import { memberErrorMessage } from "./store";

export const TRANSACTIONS_LIMIT = 2000;
const LIMIT_MESSAGE = `交易紀錄最多 ${TRANSACTIONS_LIMIT.toLocaleString("zh-TW")} 筆`;
const PAGE = 1000; // Supabase 一次最多回傳 1,000 列
const CODES_PER_QUERY = 200; // 避免網址過長

export interface PortfolioData {
  transactions: readonly Transaction[];
  settings: FeeSettings;
  quotes: Readonly<Record<string, Quote>>;
}
const EMPTY: PortfolioData = { transactions: [], settings: DEFAULT_FEE_SETTINGS, quotes: {} };

const COLUMNS = "id, code, side, trade_date, shares, price, fee, tax, note, created_at";
const db = () => createSupabaseBrowserClient();
const transactionsTable = () => db().from("portfolio_transactions");

/** 資料庫的 side 有 check 限制，但產生的型別是 string */
const toTransaction = (row: Omit<Transaction, "side"> & { side: string }): Transaction => ({
  ...row,
  side: row.side as Side,
});

async function fetchTransactions(): Promise<Transaction[]> {
  const out: Transaction[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await transactionsTable()
      .select(COLUMNS)
      .order("trade_date")
      .order("created_at")
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw error;
    out.push(...data.map(toTransaction));
    if (data.length < PAGE) return out;
  }
}

async function fetchSettings(): Promise<FeeSettings> {
  const { data, error } = await db().from("portfolio_settings").select("fee_discount, min_fee").limit(1);
  if (error) throw error;
  const row = data[0];
  return row ? { fee_discount: row.fee_discount, min_fee: row.min_fee } : DEFAULT_FEE_SETTINGS;
}

async function fetchQuotes(codes: readonly string[]): Promise<Record<string, Quote>> {
  const unique = [...new Set(codes)];
  const chunks = Array.from({ length: Math.ceil(unique.length / CODES_PER_QUERY) }, (_, i) =>
    unique.slice(i * CODES_PER_QUERY, (i + 1) * CODES_PER_QUERY),
  );
  const pages = await Promise.all(
    chunks.map(async (chunk) => {
      const { data, error } = await db()
        .from("security_quotes")
        .select("code, name, kind, close, change, price_date")
        .in("code", chunk);
      if (error) throw error;
      return data;
    }),
  );
  const quotes: Record<string, Quote> = {};
  for (const r of pages.flat()) {
    if (r.code) quotes[r.code] = { ...r, code: r.code, name: r.name ?? r.code, kind: r.kind as SecurityKind };
  }
  return quotes;
}

const portfolio = createMemberResource<PortfolioData>(EMPTY, async () => {
  try {
    const [transactions, settings] = await Promise.all([fetchTransactions(), fetchSettings()]);
    const quotes = await fetchQuotes(transactions.map((t) => t.code));
    return { data: { transactions, settings, quotes }, error: null };
  } catch (error) {
    return { data: null, error };
  }
});

export type PortfolioState = ResourceState<PortfolioData>;
export const usePortfolio = portfolio.use;
export const reloadPortfolio = portfolio.reload;
export const resetPortfolioForTest = portfolio.resetForTest;

const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Taipei" });
const NOT_READY = { ok: false, message: "資料尚未載入，請稍後再試" } as const;

function setTransactions(update: (prev: readonly Transaction[]) => readonly Transaction[]) {
  portfolio.store.set((s) => ({ ...s, data: { ...s.data, transactions: update(s.data.transactions) } }));
}

/** 新的代號要補上收盤價；失敗時只是暫時沒有市值，不影響已儲存的紀錄。 */
async function ensureQuote(code: string) {
  const s = portfolio.ready();
  if (!s || s.data.quotes[code]) return;
  try {
    const quotes = await fetchQuotes([code]);
    if (portfolio.ready()?.userId !== s.userId) return;
    portfolio.store.set((prev) => ({
      ...prev,
      data: { ...prev.data, quotes: { ...prev.data.quotes, ...quotes } },
    }));
  } catch {
    // 重新整理頁面時會再讀一次
  }
}

/** 新增（id 為 null）或修改一筆交易。 */
export async function saveTransaction(id: string | null, input: TransactionInput): Promise<MutationResult> {
  const s = portfolio.ready();
  if (!s) return NOT_READY;
  const values: TransactionInput = {
    code: input.code,
    side: input.side,
    trade_date: input.trade_date,
    shares: input.shares,
    price: input.price,
    fee: input.fee,
    tax: input.side === "sell" ? input.tax : 0,
    note: input.note.trim(),
  };
  const invalid = validateTransaction(values, today());
  if (invalid) return { ok: false, message: invalid };

  const current = s.data.transactions;
  const existing = id === null ? null : current.find((t) => t.id === id);
  if (existing === undefined) return { ok: false, message: "找不到這筆交易，請重新整理" };
  if (!existing && current.length >= TRANSACTIONS_LIMIT) return { ok: false, message: LIMIT_MESSAGE };
  const draft: Transaction = {
    ...values,
    id: existing?.id ?? "new",
    created_at: existing?.created_at ?? "9999", // 同一天的最後一筆
  };
  // 只檢查相關的代號（修改時可能換股票），其他股票的問題不影響這筆
  const codes = new Set([values.code, existing?.code]);
  const related = current.filter((t) => t.id !== id && codes.has(t.code));
  const oversell = oversellMessage([...related, draft]);
  if (oversell) return { ok: false, message: oversell };

  const { data, error } = await (id === null
    ? transactionsTable().insert(values).select(COLUMNS).single()
    : transactionsTable().update(values).eq("id", id).select(COLUMNS).single());
  if (error) return { ok: false, message: memberErrorMessage(error, LIMIT_MESSAGE) };
  const saved = toTransaction(data);
  setTransactions((prev) => [...prev.filter((t) => t.id !== saved.id), saved]);
  await ensureQuote(saved.code);
  return { ok: true, value: undefined };
}

export async function deleteTransaction(id: string): Promise<MutationResult> {
  const s = portfolio.ready();
  if (!s) return NOT_READY;
  const code = s.data.transactions.find((t) => t.id === id)?.code;
  const related = s.data.transactions.filter((t) => t.code === code);
  const oversell = oversellMessage(related.filter((t) => t.id !== id));
  // 原本就不一致時仍要能刪除，否則使用者無法修正
  if (oversell && !oversellMessage(related)) {
    return { ok: false, message: `刪除後${oversell}，請先處理賣出紀錄` };
  }
  const { error } = await transactionsTable().delete().eq("id", id);
  if (error) return { ok: false, message: memberErrorMessage(error) };
  setTransactions((prev) => prev.filter((t) => t.id !== id));
  return { ok: true, value: undefined };
}

export async function saveSettings(settings: FeeSettings): Promise<MutationResult> {
  if (!portfolio.ready()) return NOT_READY;
  const invalid = validateSettings(settings);
  if (invalid) return { ok: false, message: invalid };
  const { error } = await db().from("portfolio_settings").upsert(settings, { onConflict: "user_id" });
  if (error) return { ok: false, message: memberErrorMessage(error) };
  portfolio.store.set((s) => ({ ...s, data: { ...s.data, settings } }));
  return { ok: true, value: undefined };
}

/** 以代號開頭或名稱包含的文字搜尋個股與 ETF（最多 20 檔）。 */
export async function searchSecurities(text: string): Promise<Security[]> {
  // 引號、反斜線、萬用字元會改變查詢語法，直接移除
  const q = text.replace(/["\\%_*]/g, "").trim();
  if (!q) return [];
  const { data, error } = await db()
    .from("security_quotes")
    .select("code, name, kind")
    .or(`code.ilike."${q}%",name.ilike."%${q}%"`)
    .order("code")
    .limit(20);
  if (error) throw error;
  return data.flatMap((r) =>
    r.code ? [{ code: r.code, name: r.name ?? r.code, kind: r.kind as SecurityKind }] : [],
  );
}
