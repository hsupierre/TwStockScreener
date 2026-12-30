/**
 * 單元測試用的瀏覽器端 Supabase client（記憶體資料表，不連網路）。
 * 只實作會員功能用到的部分：auth 事件、select/insert/update/delete、eq、in、or（ilike）、order、range、single、rpc、upsert。
 * vitest.setup.ts 會把 `@/lib/supabase/client` 換成這個。
 */
import type { Session, User } from "@supabase/supabase-js";
import { vi } from "vitest";

type Row = Record<string, unknown>;
type AuthCallback = (event: string, session: Session | null) => void;
export interface FakeError {
  message: string;
  code?: string;
  hint?: string | null;
}

export const fake = {
  session: null as Session | null,
  tables: {} as Record<string, Row[]>,
  /** 下一個資料表操作回傳的錯誤（用一次就清除） */
  nextError: null as FakeError | null,
  listeners: [] as AuthCallback[],
  seq: 0,
  rpc: vi.fn(async (_fn: string, _args?: unknown): Promise<{ data: unknown; error: FakeError | null }> => ({
    data: null,
    error: null,
  })),
  signInWithOAuth: vi.fn(async (_opts: unknown) => ({ data: {}, error: null as FakeError | null })),

  reset() {
    this.session = null;
    this.tables = {
      watchlist_items: [],
      saved_screens: [],
      portfolio_transactions: [],
      portfolio_settings: [],
      portfolio_dividends: [],
      ex_rights: [],
    };
    this.nextError = null;
    this.listeners = [];
    this.seq = 0;
    this.rpc.mockClear();
    this.signInWithOAuth.mockClear();
  },

  /** 模擬登入完成（觸發 SIGNED_IN）。 */
  signIn(user: Partial<User> & { id: string }) {
    this.session = { user: { user_metadata: {}, ...user } as User } as Session;
    for (const cb of this.listeners) cb("SIGNED_IN", this.session);
  },
};

/** 登入就能讀的資料表（沒有 user_id），對應 migration 裡只開放給 authenticated 的 view。 */
const MEMBER_READABLE = new Set([
  "daily_prices",
  "security_quotes",
  "ex_rights",
  "etf_splits",
  "market_indices",
]);

/** 同一個會員不能重複的欄位組合 */
const UNIQUE: Record<string, string[]> = {
  watchlist_items: ["code"],
  portfolio_dividends: ["code", "ex_date"],
};

class Query implements PromiseLike<{ data: unknown; error: FakeError | null }> {
  private op: "select" | "insert" | "update" | "delete" = "select";
  private payload: Row | Row[] | null = null;
  private filters: ((r: Row) => boolean)[] = [];
  private orders: { column: string; dir: 1 | -1 }[] = [];
  private window: [number, number] | null = null;
  private merge = false;
  private returning = false;
  private one = false;

  constructor(private table: string) {}

  select() {
    if (this.op !== "select") this.returning = true;
    return this;
  }
  insert(row: Row | Row[]) {
    this.op = "insert";
    this.payload = row;
    return this;
  }
  /** 每人一列的設定表：已有資料就更新 */
  upsert(row: Row) {
    this.merge = true;
    return this.insert(row);
  }
  update(values: Row) {
    this.op = "update";
    this.payload = values;
    return this;
  }
  delete() {
    this.op = "delete";
    return this;
  }
  eq(column: string, value: unknown) {
    this.filters.push((r) => r[column] === value);
    return this;
  }
  gte(column: string, value: string) {
    this.filters.push((r) => String(r[column]) >= value);
    return this;
  }
  in(column: string, values: readonly unknown[]) {
    this.filters.push((r) => values.includes(r[column]));
    return this;
  }
  /** 只支援 `欄位.ilike."樣式"`，% 為萬用字元 */
  or(expression: string) {
    const tests = [...expression.matchAll(/(\w+)\.ilike\."([^"]*)"/g)].map(([, column, pattern]) => {
      const re = new RegExp(`^${pattern!.replaceAll("%", ".*")}$`, "i");
      return (r: Row) => re.test(String(r[column!]));
    });
    this.filters.push((r) => tests.some((t) => t(r)));
    return this;
  }
  order(column: string, opts?: { ascending?: boolean }) {
    this.orders.push({ column, dir: opts?.ascending === false ? -1 : 1 });
    return this;
  }
  limit(n: number) {
    this.window = [0, n];
    return this;
  }
  range(from: number, to: number) {
    this.window = [from, to + 1];
    return this;
  }
  single() {
    this.one = true;
    return this;
  }

  private run(): { data: unknown; error: FakeError | null } {
    if (fake.nextError) {
      const error = fake.nextError;
      fake.nextError = null;
      return { data: null, error };
    }
    const userId = fake.session?.user.id;
    if (!userId) return { data: null, error: { message: "permission denied", code: "42501" } };
    const rows = (fake.tables[this.table] ??= []);
    // RLS：會員資料只看得到自己的；行情（daily_prices）登入就能讀
    const own = (r: Row) => MEMBER_READABLE.has(this.table) || r.user_id === userId;
    const match = (r: Row) => own(r) && this.filters.every((f) => f(r));

    let result: Row[];
    const existing = this.merge ? rows.find(own) : undefined;
    if (existing) {
      result = [Object.assign(existing, this.payload)];
    } else if (this.op === "insert") {
      result = [this.payload ?? {}].flat().map((payload) => {
        fake.seq += 1;
        const at = new Date(Date.UTC(2026, 9, 25, 0, 0, fake.seq)).toISOString();
        return { id: `id-${fake.seq}`, user_id: userId, created_at: at, updated_at: at, ...payload };
      });
      const unique = UNIQUE[this.table];
      const duplicated = (row: Row) => rows.some((r) => own(r) && unique!.every((c) => r[c] === row[c]));
      if (unique && result.some(duplicated)) {
        return { data: null, error: { message: "duplicate key", code: "23505" } };
      }
      rows.push(...result);
    } else if (this.op === "update") {
      result = rows.filter(match);
      for (const r of result) Object.assign(r, this.payload);
    } else if (this.op === "delete") {
      result = rows.filter(match);
      fake.tables[this.table] = rows.filter((r) => !match(r));
    } else {
      result = rows.filter(match);
      if (this.orders.length > 0) {
        result = [...result].sort((a, b) => {
          for (const { column, dir } of this.orders) {
            const c = dir * String(a[column]).localeCompare(String(b[column]));
            if (c !== 0) return c;
          }
          return 0;
        });
      }
      if (this.window) result = result.slice(...this.window);
    }

    if (this.op !== "select" && !this.returning) return { data: null, error: null };
    if (this.one) {
      return result.length === 1
        ? { data: { ...result[0] }, error: null }
        : { data: null, error: { message: "no rows", code: "PGRST116" } };
    }
    return { data: result.map((r) => ({ ...r })), error: null };
  }

  then<A = { data: unknown; error: FakeError | null }, B = never>(
    onfulfilled?: ((value: { data: unknown; error: FakeError | null }) => A | PromiseLike<A>) | null,
    onrejected?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    return Promise.resolve()
      .then(() => this.run())
      .then(onfulfilled, onrejected);
  }
}

export function createFakeSupabaseClient() {
  return {
    auth: {
      onAuthStateChange(cb: AuthCallback) {
        fake.listeners.push(cb);
        // 真實 client 也是非同步送出 INITIAL_SESSION
        queueMicrotask(() => cb("INITIAL_SESSION", fake.session));
        return { data: { subscription: { unsubscribe() {} } } };
      },
      async signOut() {
        fake.session = null;
        for (const cb of fake.listeners) cb("SIGNED_OUT", null);
        return { error: null };
      },
      signInWithOAuth: (opts: unknown) => fake.signInWithOAuth(opts),
    },
    from: (table: string) => new Query(table),
    rpc: (fn: string, args?: unknown) => fake.rpc(fn, args),
  };
}
