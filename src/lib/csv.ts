/** CSV 的共用工具：輸出、下載、解碼與解析。 */

export type CsvValue = string | number | null;

function escapeCell(value: CsvValue): string {
  if (value === null) return "";
  const s = String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** 開頭加上 UTF-8 BOM，Excel 才能正確顯示中文。 */
export function csvText(rows: readonly (readonly CsvValue[])[]): string {
  return "\uFEFF" + rows.map((r) => r.map(escapeCell).join(",")).join("\r\n") + "\r\n";
}

/** 台灣日期，例如 20261230 */
export const csvDate = (date: Date = new Date()) =>
  date.toLocaleDateString("sv-SE", { timeZone: "Asia/Taipei" }).replaceAll("-", "");

export function downloadCsv(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const EXCEL_FILE = "這是 Excel 檔，請先另存成 CSV，或在 Excel 選取表格後複製貼上";

/** 檔案內容轉文字：支援 UTF-8、Excel 的 UTF-16，以及台灣券商常用的 Big5。 */
export function decodeCsv(buffer: ArrayBuffer): { ok: true; text: string } | { ok: false; message: string } {
  const b = new Uint8Array(buffer);
  const startsWith = (...bytes: number[]) => bytes.every((v, i) => b[i] === v);
  // xlsx（zip）與舊版 xls
  if (startsWith(0x50, 0x4b, 0x03, 0x04) || startsWith(0xd0, 0xcf, 0x11, 0xe0))
    return { ok: false, message: EXCEL_FILE };
  let text: string;
  if (startsWith(0xff, 0xfe)) text = new TextDecoder("utf-16le").decode(b);
  else {
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(b);
    } catch {
      text = new TextDecoder("big5").decode(b);
    }
  }
  // 有些券商的 .xls 其實是網頁表格
  if (/^\s*<(!doctype|html|table|meta|\?xml)/i.test(text)) return { ok: false, message: EXCEL_FILE };
  return { ok: true, text };
}

export interface CsvLine {
  /** 在檔案中的列號（從 1 開始） */
  line: number;
  cells: string[];
}

/** 解析分隔文字；支援雙引號包住的逗號與換行。略過空白列。 */
export function parseDelimited(text: string, delimiter: string): CsvLine[] {
  const out: CsvLine[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  let start = 1;
  const endRow = () => {
    cells.push(cell.trim());
    if (cells.some((c) => c !== "")) out.push({ line: start, cells });
    cells = [];
    cell = "";
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === "\n") line++;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && (cell.trim() === "" || cell.trim() === "=")) {
      // ="0050"：券商用來避免 Excel 去掉開頭 0 的寫法
      cell = "";
      quoted = true;
    } else if (c === delimiter) {
      cells.push(cell.trim());
      cell = "";
    } else if (c === "\n") {
      endRow();
      start = line;
    } else if (c !== "\r" && c !== "\uFEFF") cell += c;
  }
  endRow();
  return out;
}
