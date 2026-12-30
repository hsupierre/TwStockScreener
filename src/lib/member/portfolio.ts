"use client";

import { sharesHeldBefore } from "@/lib/portfolio/dividends";
import type { ParsedTrade, RowError } from "@/lib/portfolio/csv";
import { DEFAULT_FEE_SETTINGS } from "@/lib/portfolio/fees";
import { codeCandidates, type ImportContext, type Split } from "@/lib/portfolio/import-plan";
import type {
  Dividend,
  DividendInput,
  ExEvent,
  FeeSettings,
  Quote,
  Security,
  SecurityKind,
  Side,
  Transaction,
  TransactionInput,
} from "@/lib/portfolio/types";
import {
  oversellMessage,
  validateDividend,
  validateSettings,
  validateTransaction,
} from "@/lib/portfolio/validate";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

import { createMemberResource, type ResourceState } from "./resource";
import type { MutationResult } from "./screens";
import { memberErrorMessage } from "./store";

export const TRANSACTIONS_LIMIT = 2000;
const LIMIT_MESSAGE = `交易紀錄最多 ${TRANSACTIONS_LIMIT.toLocaleString("zh-TW")} 筆`;
export const DIVIDENDS_LIMIT = 2000;
const DIVIDENDS_LIMIT_MESSAGE = `股利紀錄最多 ${DIVIDENDS_LIMIT.toLocaleString("zh-TW")} 筆`;
const PAGE = 1000; // Supabase 一次最多回傳 1,000 列
const CODES_PER_QUERY = 200; // 避免網址過長

export interface PortfolioData {
  transactions: readonly Transaction[];
  settings: FeeSettings;
  quotes: Readonly<Record<string, Quote>>;
  /** 已入帳（或略過）的股利 */
  dividends: readonly Dividend[];
  /** 交易過的股票的除權息，從第一筆交易開始 */
  exEvents: readonly ExEvent[];
}
const EMPTY: PortfolioData = {
  transactions: [],
  settings: DEFAULT_FEE_SETTINGS,
  quotes: {},
  dividends: [],
  exEvents: [],
};

const COLUMNS = "id, code, side, trade_date, shares, price, fee, tax, note, created_at";
const DIVIDEND_COLUMNS = "id, code, ex_date, shares, cash, stock_shares, note";
const db = () => createSupabaseBrowserClient();
const transactionsTable = () => db().from("portfolio_transactions");
const dividendsTable = () => db().from("portfolio_dividends");

/** 資料庫的 side 有 check 限制，但產生的型別是 string */
const toTransaction = (row: Omit<Transaction, "side"> & { side: string }): Transaction => ({
  ...row,
  side: row.side as Side,
});

/** 分頁讀取全部資料；查詢必須有能唯一排序的 order。 */
async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error || !data) throw error;
    out.push(...data);
    if (data.length < PAGE) return out;
  }
}

export function chunkCodes(codes: readonly string[]): string[][] {
  const unique = [...new Set(codes)];
  return Array.from({ length: Math.ceil(unique.length / CODES_PER_QUERY) }, (_, i) =>
    unique.slice(i * CODES_PER_QUERY, (i + 1) * CODES_PER_QUERY),
  );
}

async function fetchTransactions(): Promise<Transaction[]> {
  const rows = await fetchAll((from, to) =>
    transactionsTable().select(COLUMNS).order("trade_date").order("created_at").order("id").range(from, to),
  );
  return rows.map(toTransaction);
}

const fetchDividends = (): Promise<Dividend[]> =>
  fetchAll((from, to) =>
    dividendsTable().select(DIVIDEND_COLUMNS).order("ex_date").order("id").range(from, to),
  );

/** 這些交易的股票，從第一筆交易日起的除權息。 */
async function fetchExEvents(transactions: readonly Transaction[]): Promise<ExEvent[]> {
  if (transactions.length === 0) return [];
  const since = transactions.reduce(
    (min, t) => (t.trade_date < min ? t.trade_date : min),
    transactions[0]!.trade_date,
  );
  const pages = await Promise.all(
    chunkCodes(transactions.map((t) => t.code)).map((codes) =>
      fetchAll((from, to) =>
        db()
          .from("ex_rights")
          .select("code, trade_date, cash_dividend, stock_per_1000")
          .in("code", codes)
          .gte("trade_date", since)
          .order("trade_date")
          .order("code")
          .range(from, to),
      ),
    ),
  );
  return pages.flat();
}

async function fetchSettings(): Promise<FeeSettings> {
  const { data, error } = await db().from("portfolio_settings").select("fee_discount, min_fee").limit(1);
  if (error) throw error;
  const row = data[0];
  return row ? { fee_discount: row.fee_discount, min_fee: row.min_fee } : DEFAULT_FEE_SETTINGS;
}

async function fetchQuotes(
  values: readonly string[],
  column: "code" | "name" = "code",
): Promise<Record<string, Quote>> {
  const pages = await Promise.all(
    chunkCodes(values).map(async (chunk) => {
      const { data, error } = await db()
        .from("security_quotes")
        .select("code, name, kind, close, change, price_date")
        .in(column, chunk);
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
    const [transactions, settings, dividends] = await Promise.all([
      fetchTransactions(),
      fetchSettings(),
      fetchDividends(),
    ]);
    const [quotes, exEvents] = await Promise.all([
      fetchQuotes([...transactions, ...dividends].map((r) => r.code)),
      fetchExEvents(transactions),
    ]);
    return { data: { transactions, settings, quotes, dividends, exEvents }, error: null };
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

function patch(update: (prev: PortfolioData) => Partial<PortfolioData>) {
  portfolio.store.set((s) => ({ ...s, data: { ...s.data, ...update(s.data) } }));
}

function setTransactions(update: (prev: readonly Transaction[]) => readonly Transaction[]) {
  patch((data) => ({ transactions: update(data.transactions) }));
}

/** 補上這個代號的收盤價與除權息；失敗時只是暫時沒有市值和股利提示，不影響已儲存的紀錄。 */
async function loadSecurity(code: string) {
  const s = portfolio.ready();
  if (!s) return;
  try {
    const [quotes, events] = await Promise.all([
      s.data.quotes[code] ? {} : fetchQuotes([code]),
      fetchExEvents(s.data.transactions.filter((t) => t.code === code)),
    ]);
    if (portfolio.ready()?.userId !== s.userId) return;
    patch((data) => ({
      quotes: { ...data.quotes, ...quotes },
      exEvents: [...data.exEvents.filter((e) => e.code !== code), ...events],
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
  const oversell = oversellMessage(
    [...related, draft],
    s.data.dividends.filter((d) => codes.has(d.code)),
  );
  if (oversell) return { ok: false, message: oversell };

  const { data, error } = await (id === null
    ? transactionsTable().insert(values).select(COLUMNS).single()
    : transactionsTable().update(values).eq("id", id).select(COLUMNS).single());
  if (error) return { ok: false, message: memberErrorMessage(error, LIMIT_MESSAGE) };
  const saved = toTransaction(data);
  setTransactions((prev) => [...prev.filter((t) => t.id !== saved.id), saved]);
  await loadSecurity(saved.code);
  return { ok: true, value: undefined };
}

async function fetchSplits(codes: readonly string[]): Promise<Split[]> {
  const pages = await Promise.all(
    chunkCodes(codes).map(async (chunk) => {
      const { data, error } = await db()
        .from("etf_splits")
        .select("code, trade_date, ratio")
        .in("code", chunk);
      if (error) throw error;
      return data;
    }),
  );
  return pages.flat().map((s) => ({ code: s.code, date: s.trade_date, ratio: s.ratio }));
}

/** 查出檔案裡的股票與 ETF 分割，準備好規劃匯入需要的資料；還不會寫入。 */
export async function prepareImport(
  trades: readonly ParsedTrade[],
  errors: readonly RowError[],
): Promise<MutationResult<ImportContext>> {
  const s = portfolio.ready();
  if (!s) return NOT_READY;
  try {
    const [byCode, byName] = await Promise.all([
      fetchQuotes(trades.flatMap((t) => codeCandidates(t.code))),
      fetchQuotes(
        trades.flatMap((t) => (!t.code && t.name ? [t.name] : [])),
        "name",
      ),
    ]);
    const securities = Object.values({ ...byCode, ...byName });
    const splits = await fetchSplits(securities.filter((q) => q.kind === "etf").map((q) => q.code));
    const { transactions: existing, dividends, settings } = s.data;
    return {
      ok: true,
      value: { trades, errors, securities, splits, existing, dividends, settings, today: today() },
    };
  } catch {
    return { ok: false, message: "讀取股票資料失敗，請稍後再試" };
  }
}

/** 一次匯入多筆（已由 planImport 檢查過）；全部成功或全部失敗。 */
export async function importTransactions(inputs: readonly TransactionInput[]): Promise<MutationResult> {
  const s = portfolio.ready();
  if (!s) return NOT_READY;
  if (s.data.transactions.length + inputs.length > TRANSACTIONS_LIMIT)
    return { ok: false, message: LIMIT_MESSAGE };
  // 同一次新增的 created_at 會相同，逐筆加 1 毫秒才能保留同一天的先後順序
  const now = Date.now();
  const { error } = await transactionsTable().insert(
    inputs.map((t, i) => ({ ...t, note: t.note.trim(), created_at: new Date(now + i).toISOString() })),
  );
  if (error) return { ok: false, message: memberErrorMessage(error, LIMIT_MESSAGE) };
  try {
    const transactions = await fetchTransactions();
    const [quotes, exEvents] = await Promise.all([
      fetchQuotes([...transactions, ...s.data.dividends].map((r) => r.code)),
      fetchExEvents(transactions),
    ]);
    if (portfolio.ready()?.userId === s.userId) patch(() => ({ transactions, quotes, exEvents }));
  } catch {
    portfolio.reload(); // 已經儲存，只是重新讀取失敗
  }
  return { ok: true, value: undefined };
}

export async function deleteTransaction(id: string): Promise<MutationResult> {
  const s = portfolio.ready();
  if (!s) return NOT_READY;
  const code = s.data.transactions.find((t) => t.id === id)?.code;
  const related = s.data.transactions.filter((t) => t.code === code);
  const dividends = s.data.dividends.filter((d) => d.code === code);
  const oversell = oversellMessage(
    related.filter((t) => t.id !== id),
    dividends,
  );
  // 原本就不一致時仍要能刪除，否則使用者無法修正
  if (oversell && !oversellMessage(related, dividends)) {
    return { ok: false, message: `刪除後${oversell}，請先處理賣出紀錄` };
  }
  const { error } = await transactionsTable().delete().eq("id", id);
  if (error) return { ok: false, message: memberErrorMessage(error) };
  setTransactions((prev) => prev.filter((t) => t.id !== id));
  return { ok: true, value: undefined };
}

const dividendError = (error: Parameters<typeof memberErrorMessage>[0]) =>
  error?.code === "23505"
    ? "這檔股票在這一天已經有股利紀錄"
    : memberErrorMessage(error, DIVIDENDS_LIMIT_MESSAGE);

/** 一次入帳多筆（系統試算的股利）；全部成功或全部失敗。 */
export async function addDividends(inputs: readonly DividendInput[]): Promise<MutationResult> {
  const s = portfolio.ready();
  if (!s) return NOT_READY;
  for (const input of inputs) {
    const invalid = validateDividend(input, today());
    if (invalid) return { ok: false, message: invalid };
  }
  if (s.data.dividends.length + inputs.length > DIVIDENDS_LIMIT)
    return { ok: false, message: DIVIDENDS_LIMIT_MESSAGE };
  const { data, error } = await dividendsTable()
    .insert(inputs.map((d) => ({ ...d, note: d.note.trim() })))
    .select(DIVIDEND_COLUMNS);
  if (error) return { ok: false, message: dividendError(error) };
  patch((prev) => ({ dividends: [...prev.dividends, ...data] }));
  const known = portfolio.ready()?.data.quotes ?? {};
  await Promise.all(
    [...new Set(data.map((d) => d.code))].filter((c) => !known[c]).map((c) => loadSecurity(c)),
  );
  return { ok: true, value: undefined };
}

/** 新增（id 為 null）或修改一筆股利；代號與除權息日建立後不能改。持股由交易紀錄計算。 */
export async function saveDividend(
  id: string | null,
  input: Omit<DividendInput, "shares">,
): Promise<MutationResult> {
  const s = portfolio.ready();
  if (!s) return NOT_READY;
  const others = s.data.dividends.filter((d) => d.id !== id);
  const values: DividendInput = {
    ...input,
    shares: sharesHeldBefore(s.data.transactions, others, input.code, input.ex_date),
  };
  if (id === null) return addDividends([values]);

  const invalid = validateDividend(values, today());
  if (invalid) return { ok: false, message: invalid };
  const blocked = dividendOversell(s.data, input.code, [...others, { ...values, id }]);
  if (blocked) return { ok: false, message: blocked };
  const { shares, cash, stock_shares, note } = values;
  const { data, error } = await dividendsTable()
    .update({ shares, cash, stock_shares, note: note.trim() })
    .eq("id", id)
    .select(DIVIDEND_COLUMNS)
    .single();
  if (error) return { ok: false, message: dividendError(error) };
  patch((prev) => ({ dividends: prev.dividends.map((d) => (d.id === id ? data : d)) }));
  return { ok: true, value: undefined };
}

/** 減少配股後，之後的賣出可能超過持有股數；原本就不一致時不擋。 */
function dividendOversell(data: PortfolioData, code: string, next: readonly Dividend[]): string | null {
  const trades = data.transactions.filter((t) => t.code === code);
  const only = (list: readonly Dividend[]) => list.filter((d) => d.code === code);
  const message = oversellMessage(trades, only(next));
  return message && !oversellMessage(trades, only(data.dividends))
    ? `變更後${message}，請先處理賣出紀錄`
    : null;
}

export async function deleteDividend(id: string): Promise<MutationResult> {
  const s = portfolio.ready();
  if (!s) return NOT_READY;
  const target = s.data.dividends.find((d) => d.id === id);
  const rest = s.data.dividends.filter((d) => d.id !== id);
  const blocked = target && dividendOversell(s.data, target.code, rest);
  if (blocked) return { ok: false, message: blocked };
  const { error } = await dividendsTable().delete().eq("id", id);
  if (error) return { ok: false, message: memberErrorMessage(error) };
  patch((prev) => ({ dividends: prev.dividends.filter((d) => d.id !== id) }));
  return { ok: true, value: undefined };
}

export async function saveSettings(settings: FeeSettings): Promise<MutationResult> {
  if (!portfolio.ready()) return NOT_READY;
  const invalid = validateSettings(settings);
  if (invalid) return { ok: false, message: invalid };
  const { error } = await db().from("portfolio_settings").upsert(settings, { onConflict: "user_id" });
  if (error) return { ok: false, message: memberErrorMessage(error) };
  patch(() => ({ settings }));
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
