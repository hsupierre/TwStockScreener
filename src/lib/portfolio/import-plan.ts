import { buildLedger } from "./compute";
import type { ParsedTrade, RowError } from "./csv";
import { sharesHeldBefore } from "./dividends";
import { estimateCosts } from "./fees";
import type { Dividend, FeeSettings, Security, Transaction, TransactionInput } from "./types";
import { oversellMessage, validateTransaction } from "./validate";

export interface Split {
  code: string;
  date: string;
  /** 1 股變成幾股 */
  ratio: number;
}

export interface ImportContext {
  trades: readonly ParsedTrade[];
  errors: readonly RowError[];
  securities: readonly Security[];
  splits: readonly Split[];
  existing: readonly Transaction[];
  dividends: readonly Dividend[];
  settings: FeeSettings;
  today: string;
}

export interface PlannedTrade {
  /** 檔案列號；系統補上的分割為 null */
  line: number | null;
  name: string;
  /** 手續費或證交稅由系統試算 */
  estimated: boolean;
  input: TransactionInput;
}

export interface ImportPlan {
  /** 依匯入順序（日期由舊到新） */
  items: PlannedTrade[];
  duplicates: number;
  errors: RowError[];
  notices: string[];
}

/** Excel 會去掉開頭的 0（0050 → 50、00878 → 878），列出可能的原始代號。 */
export function codeCandidates(code: string): string[] {
  if (!code) return [];
  return [...new Set([code, ...[4, 5, 6].map((n) => code.padStart(n, "0"))])];
}

function resolve(t: ParsedTrade, byCode: Map<string, Security>, byName: Map<string, Security>) {
  if (!t.code) return byName.get(t.name);
  const found = codeCandidates(t.code).flatMap((c) => byCode.get(c) ?? []);
  // 6208 可能是日揚，也可能是少了 0 的 006208，有名稱時以名稱為準
  return found.find((s) => s.name === t.name) ?? found[0];
}

const tradeKey = (t: Pick<TransactionInput, "code" | "side" | "trade_date" | "shares" | "price">) =>
  [t.code, t.side, t.trade_date, t.shares, t.price].join("|");

const toDraft = (item: PlannedTrade, i: number): Transaction => ({
  ...item.input,
  id: `import-${i}`,
  created_at: `9999-${String(i).padStart(6, "0")}`, // 排在同一天已有的交易之後
});

/** 決定哪些交易可以匯入。同一檔只要有賣超就整檔不匯入，避免損益算錯。 */
export function planImport(ctx: ImportContext, includeDuplicates = false): ImportPlan {
  const byCode = new Map(ctx.securities.map((s) => [s.code, s]));
  const byName = new Map(ctx.securities.map((s) => [s.name, s]));
  const errors: RowError[] = [...ctx.errors];
  const notices: string[] = [];

  const counts = new Map<string, number>();
  for (const t of ctx.existing) counts.set(tradeKey(t), (counts.get(tradeKey(t)) ?? 0) + 1);

  let duplicates = 0;
  let items: PlannedTrade[] = [];
  for (const t of ctx.trades) {
    const security = resolve(t, byCode, byName);
    if (!security) {
      errors.push({ line: t.line, message: `找不到「${t.code || t.name}」，只支援上市櫃普通股與新台幣 ETF` });
      continue;
    }
    const { code, kind, name } = security;
    const costs = estimateCosts({ ...t, code, kind }, ctx.settings);
    const input: TransactionInput = {
      code,
      side: t.side,
      trade_date: t.trade_date,
      shares: t.shares,
      price: t.price,
      fee: t.fee ?? costs.fee,
      tax: t.side === "sell" ? (t.tax ?? costs.tax) : 0,
      note: t.note,
    };
    const invalid = validateTransaction(input, ctx.today);
    if (invalid) {
      errors.push({ line: t.line, message: `${name}：${invalid}` });
      continue;
    }
    const left = counts.get(tradeKey(input)) ?? 0;
    if (left > 0) {
      counts.set(tradeKey(input), left - 1);
      duplicates++;
      if (!includeDuplicates) continue;
    }
    items.push({
      line: t.line,
      name,
      estimated: t.fee === null || (t.side === "sell" && t.tax === null),
      input,
    });
  }

  // 同一天依檔案順序；券商的檔案常是新的在前，要先反過來
  if (items.length > 1 && items[0]!.input.trade_date > items.at(-1)!.input.trade_date) items.reverse();
  const byDate = (a: PlannedTrade, b: PlannedTrade) =>
    a.input.trade_date < b.input.trade_date ? -1 : a.input.trade_date > b.input.trade_date ? 1 : 0;
  items.sort(byDate);

  for (const code of new Set(items.map((i) => i.input.code))) {
    const others = items.filter((i) => i.input.code !== code);
    const existing = ctx.existing.filter((t) => t.code === code);
    const dividends = ctx.dividends.filter((d) => d.code === code);
    const inFileOrder = items.filter((i) => i.input.code === code);
    const buysFirst = [...inFileOrder].sort(
      (a, b) => byDate(a, b) || a.input.side.localeCompare(b.input.side), // buy < sell
    );
    const oversold = (list: readonly PlannedTrade[]) =>
      buildLedger([...existing, ...list.map(toDraft)], dividends).oversell !== null;

    const attempts = [inFileOrder, buysFirst].map((list) =>
      withSplits(
        list,
        existing,
        dividends,
        ctx.splits.filter((s) => s.code === code),
      ),
    );
    const chosen = attempts.find((a) => !oversold(a.items)) ?? attempts[0]!;
    const message = oversellMessage([...existing, ...chosen.items.map(toDraft)], dividends);
    if (message) {
      const lines = inFileOrder.map((i) => i.line!);
      errors.push({
        line: Math.min(...lines),
        message: `${inFileOrder[0]!.name}（共 ${lines.length} 筆）：${message}。可能缺少更早的買進，補上後再匯入一次`,
      });
      items = others;
      continue;
    }
    notices.push(...chosen.notices);
    items = [...others, ...chosen.items];
  }
  items.sort(byDate);
  errors.sort((a, b) => a.line - b.line);
  return { items, duplicates, errors, notices };
}

/** 使用者自己記錄分割時，日期可能填入帳日，不一定是恢復買賣日 */
const SPLIT_WINDOW_DAYS = 14;
const daysBetween = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

/** ETF 分割前就持有的，補上 0 元買進，股數與成本才會正確。 */
function withSplits(
  list: readonly PlannedTrade[],
  existing: readonly Transaction[],
  dividends: readonly Dividend[],
  splits: readonly Split[],
): { items: PlannedTrade[]; notices: string[] } {
  let items = [...list];
  const notices: string[] = [];
  const { name, input } = list[0]!;
  for (const split of [...splits].sort((a, b) => (a.date < b.date ? -1 : 1))) {
    const all = [...existing, ...items.map(toDraft)];
    const held = sharesHeldBefore(all, dividends, input.code, split.date);
    // 前後有 0 元買進：使用者或前一次匯入已經處理過
    const recorded = all.some(
      (t) => t.side === "buy" && t.price === 0 && daysBetween(t.trade_date, split.date) <= SPLIT_WINDOW_DAYS,
    );
    if (held <= 0 || recorded) continue;
    if (split.ratio < 1) {
      notices.push(`${name} 在 ${split.date} 反分割，股數會減少，目前無法自動處理，請自行核對持股。`);
      continue;
    }
    const shares = Math.floor(held * split.ratio + 1e-6) - held;
    if (shares <= 0) continue;
    const label = `1 拆 ${Number(split.ratio.toFixed(2))}`;
    const added: PlannedTrade = {
      line: null,
      name,
      estimated: false,
      input: {
        code: input.code,
        side: "buy",
        trade_date: split.date,
        shares,
        price: 0,
        fee: 0,
        tax: 0,
        note: `ETF 分割（${label}）`,
      },
    };
    const at = items.findIndex((i) => i.input.trade_date >= split.date);
    items = at < 0 ? [...items, added] : [...items.slice(0, at), added, ...items.slice(at)];
    notices.push(
      `${name} 在 ${split.date} 分割（${label}），已補上增加的 ${shares.toLocaleString("zh-TW")} 股（成本 0 元）。`,
    );
  }
  return { items, notices };
}
