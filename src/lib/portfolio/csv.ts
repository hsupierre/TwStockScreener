import { type CsvLine, csvText, parseDelimited } from "@/lib/csv";

import { sortTransactions } from "./compute";
import type { Side, Transaction } from "./types";

/** 辨識的欄位名稱（去掉空白、括號與單位後完全相同才算）。各券商的名稱不同，常見的都列入。 */
const HEADERS = {
  date: ["成交日期", "交易日期", "買賣日期", "成交日", "交易日", "日期", "date"],
  code: [
    "代號",
    "代碼",
    "股號",
    "股票代號",
    "股票代碼",
    "證券代號",
    "證券代碼",
    "商品代號",
    "商品代碼",
    "symbol",
    "code",
  ],
  name: ["名稱", "股名", "股票名稱", "證券名稱", "商品名稱", "股票", "證券", "商品", "name"],
  side: [
    "買賣",
    "買賣別",
    "買/賣",
    "交易別",
    "交易類別",
    "交易類型",
    "交易種類",
    "委託類別",
    "委託種類",
    "種類",
    "類別",
    "side",
  ],
  shares: ["股數", "成交股數", "交易股數", "數量", "成交數量", "shares", "quantity"],
  lots: ["張數", "成交張數"],
  price: ["成交價", "成交價格", "成交單價", "成交均價", "單價", "價格", "均價", "price"],
  fee: ["手續費", "交易手續費", "fee"],
  tax: ["證交稅", "交易稅", "證券交易稅", "稅", "稅額", "稅金", "tax"],
  note: ["備註", "註記", "note"],
} as const;
type Field = keyof typeof HEADERS;

const FIELD_OF = new Map(
  Object.entries(HEADERS).flatMap(([field, names]) => names.map((n) => [n as string, field as Field])),
);

export interface ParsedTrade {
  line: number;
  /** 檔案上的代號，可能少了開頭的 0；沒有代號欄時為空字串 */
  code: string;
  name: string;
  side: Side;
  trade_date: string;
  shares: number;
  price: number;
  /** null：檔案沒有提供，由系統試算 */
  fee: number | null;
  tax: number | null;
  note: string;
}
export interface RowError {
  line: number;
  message: string;
}
export type ParseResult =
  { ok: true; trades: ParsedTrade[]; errors: RowError[] } | { ok: false; message: string };

const HEADER_SCAN = 30; // 券商檔案的標題列前面常有帳號、查詢期間
export const MAX_ROWS = 5000;

type Columns = Record<Field, number[]>;

function readHeader(cells: readonly string[]): Columns {
  const columns = Object.fromEntries(Object.keys(HEADERS).map((k) => [k, [] as number[]])) as Columns;
  cells.forEach((cell, i) => {
    const text = cell.normalize("NFKC").replace(/\s/g, "").toLowerCase();
    const field = FIELD_OF.get(text.replace(/\([^)]*\)/g, ""));
    // 「數量(張)」要換算成股數
    if (field) columns[field === "shares" && /\(.*張.*\)/.test(text) ? "lots" : field].push(i);
  });
  return columns;
}

function missingFields(c: Columns): string[] {
  return [
    c.date.length === 0 && "成交日期",
    c.code.length + c.name.length === 0 && "代號",
    c.side.length === 0 && "買賣",
    c.shares.length + c.lots.length === 0 && "股數",
    c.price.length === 0 && "成交價",
  ].filter((v) => v !== false);
}

/** 西元或民國日期 → YYYY-MM-DD；看不懂時為 null。 */
export function parseDate(text: string): string | null {
  const s = text.normalize("NFKC").replace(/^民國/, "").trim();
  const m =
    /^(\d{2,4})[/.\-年](\d{1,2})[/.\-月](\d{1,2})日?(?=$|[\sT])/.exec(s) ??
    /^(\d{3,4})(\d{2})(\d{2})$/.exec(s);
  if (!m) return null;
  const year = Number(m[1]) < 1911 ? Number(m[1]) + 1911 : Number(m[1]);
  const iso = `${year}-${m[2]!.padStart(2, "0")}-${m[3]!.padStart(2, "0")}`;
  const date = new Date(`${iso}T00:00:00Z`);
  // 2 月 30 日會變成 3 月，轉回來就不相同
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso ? null : iso;
}

function parseSide(text: string): Side | string {
  const s = text.normalize("NFKC").trim();
  if (/融資|融券|借券|資券|[資券][買賣]/.test(s)) return `不支援融資融券（${s}）`;
  const buy = /買|^b(uy)?$/i.test(s);
  const sell = /賣|^s(ell)?$/i.test(s);
  if (buy === sell) return s ? `看不懂買賣別「${s}」` : "沒有買賣別";
  return buy ? "buy" : "sell";
}

/** 空白或「-」為 null；格式不符為 NaN。 */
function parseAmount(text: string): number | null {
  const s = text.normalize("NFKC").replace(/[,\s$元股張]/g, "");
  return /^-*$/.test(s) ? null : Number(s);
}

const CODE = /(?<![0-9A-Z])\d{4,6}[A-Z]?(?![0-9A-Z])/;

/** 代號與名稱可能在同一欄，例如「2330 台積電」、「台積電(2330)」。 */
function parseSecurity(codeCell: string, nameCell: string): { code: string; name: string } {
  const clean = (v: string) => v.normalize("NFKC").trim();
  const raw = clean(codeCell || nameCell)
    .toUpperCase()
    .replace(/\.TWO?$/, "");
  if (/^\d{1,6}[A-Z]?$/.test(raw)) return { code: raw, name: codeCell ? clean(nameCell) : "" };
  const name = clean(nameCell || codeCell);
  return {
    code: CODE.exec(raw)?.[0] ?? "",
    name: name
      .replace(CODE, "")
      .replace(/\(\s*\)/, "")
      .trim(),
  };
}

function parseRow({ line, cells }: CsvLine, columns: Columns): ParsedTrade | RowError {
  const get = (field: Field) => cells[columns[field][0] ?? -1] ?? "";
  const { code, name } = parseSecurity(get("code"), get("name"));
  const label = code || name;
  const fail = (message: string): RowError => ({ line, message: label ? `${label}：${message}` : message });

  const date = parseDate(get("date"));
  if (!date) return fail(get("date") ? `看不懂成交日期「${get("date")}」` : "沒有成交日期");
  if (!label) return fail("沒有股票代號");
  // 有些檔案分成「現股／融資」和「買／賣」兩欄，合起來看
  const side = parseSide(columns.side.map((i) => cells[i] ?? "").join(" "));
  if (side !== "buy" && side !== "sell") return fail(side);
  const lots = columns.shares.length === 0;
  const quantity = parseAmount(get(lots ? "lots" : "shares"));
  if (quantity === null || Number.isNaN(quantity)) return fail("看不懂股數");
  const price = parseAmount(get("price"));
  if (price === null || Number.isNaN(price)) return fail("看不懂成交價");
  // 有些對帳單以負數表示費用
  const cost = (field: "fee" | "tax") => {
    const v = parseAmount(get(field));
    return v === null ? null : Math.round(Math.abs(v));
  };
  const fee = cost("fee");
  const tax = cost("tax");
  if (Number.isNaN(fee) || Number.isNaN(tax)) return fail("看不懂手續費或證交稅");
  return {
    line,
    code,
    name,
    side,
    trade_date: date,
    shares: lots ? Math.round(quantity * 1000) : quantity,
    price: Math.round(price * 1e4) / 1e4, // 資料庫存 4 位小數
    fee,
    tax,
    note: get("note").replace(/^'(?=[=+\-@])/, ""),
  };
}

/** 解析 CSV，或從 Excel、網頁表格複製的文字；自動尋找標題列與分隔符號。 */
export function parseTransactions(text: string): ParseResult {
  if (!text.trim()) return { ok: false, message: "沒有內容" };
  let best: string[] | null = null;
  for (const delimiter of ["\t", ",", ";"]) {
    const lines = parseDelimited(text, delimiter);
    for (const [i, { cells }] of lines.slice(0, HEADER_SCAN).entries()) {
      const columns = readHeader(cells);
      const missing = missingFields(columns);
      if (missing.length > 0) {
        if (!best || missing.length < best.length) best = missing;
        continue;
      }
      const body = lines.slice(i + 1);
      if (body.length === 0) return { ok: false, message: "只有標題列，沒有交易" };
      if (body.length > MAX_ROWS)
        return { ok: false, message: `一次最多 ${MAX_ROWS.toLocaleString("zh-TW")} 列，請分成多個檔案` };
      const rows = body.map((l) => parseRow(l, columns));
      return {
        ok: true,
        trades: rows.filter((r): r is ParsedTrade => "side" in r),
        errors: rows.filter((r): r is RowError => "message" in r),
      };
    }
  }
  return {
    ok: false,
    message:
      best && best.length < 5
        ? `找不到這些欄位：${best.join("、")}。請確認第一列是欄位名稱，或參考範本`
        : "找不到欄位名稱。第一列需要有成交日期、代號、買賣、股數、成交價，可以參考範本",
  };
}

const EXPORT_HEADER = ["成交日期", "代號", "名稱", "買賣", "股數", "成交價", "手續費", "證交稅", "備註"];

/** 依時間順序匯出，可以直接再匯入。 */
export function transactionsCsv(
  transactions: readonly Transaction[],
  nameOf: (code: string) => string | undefined,
): string {
  return csvText([
    EXPORT_HEADER,
    ...sortTransactions(transactions).map((t) => [
      t.trade_date,
      t.code,
      nameOf(t.code) ?? "",
      t.side === "buy" ? "買進" : "賣出",
      t.shares,
      t.price,
      t.fee,
      t.tax,
      // 避免試算表把備註當成公式執行
      /^[=+\-@]/.test(t.note) ? `'${t.note}` : t.note,
    ]),
  ]);
}

export const templateCsv = (): string =>
  csvText([
    EXPORT_HEADER,
    ["2026-01-05", "2330", "台積電", "買進", 1000, 1500, 2137, 0, "範例，匯入前請刪除"],
    ["2026-02-10", "2330", "台積電", "賣出", 500, 1600, "", "", "手續費和證交稅留空會自動試算"],
  ]);
