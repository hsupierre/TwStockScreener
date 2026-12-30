import { describe, expect, it } from "vitest";

import { csvText, decodeCsv, parseDelimited } from "./csv";

const buffer = (bytes: number[]) => new Uint8Array(bytes).buffer;

describe("decodeCsv", () => {
  it("UTF-8（含 BOM）、Big5、UTF-16", () => {
    expect(decodeCsv(new TextEncoder().encode("\uFEFF台積電").buffer as ArrayBuffer)).toEqual({
      ok: true,
      text: "台積電",
    });
    // 「買賣」的 Big5 編碼
    expect(decodeCsv(buffer([0xb6, 0x52, 0xbd, 0xe6]))).toEqual({ ok: true, text: "買賣" });
    expect(decodeCsv(buffer([0xff, 0xfe, 0xb7, 0x8c]))).toEqual({ ok: true, text: "買" });
  });

  it("Excel 檔與網頁表格請使用者另存", () => {
    expect(decodeCsv(buffer([0x50, 0x4b, 0x03, 0x04, 0]))).toMatchObject({ ok: false });
    expect(decodeCsv(buffer([0xd0, 0xcf, 0x11, 0xe0, 0]))).toMatchObject({ ok: false });
    expect(decodeCsv(new TextEncoder().encode("\n<html><table>").buffer as ArrayBuffer)).toMatchObject({
      ok: false,
    });
  });
});

describe("parseDelimited", () => {
  it('引號內的逗號、換行、跳脫引號，以及 ="0050"；列號以檔案為準', () => {
    expect(parseDelimited('a,"b,1"\r\n\r\n"x\ny","say ""hi"""\n="0050", 1 ', ",")).toEqual([
      { line: 1, cells: ["a", "b,1"] },
      { line: 3, cells: ["x\ny", 'say "hi"'] },
      { line: 5, cells: ["0050", "1"] },
    ]);
  });

  it("csvText 的輸出可以原樣讀回", () => {
    const rows = [
      ["名稱", 'a,"b"\nc'],
      ["x", "1.5"],
    ];
    expect(parseDelimited(csvText(rows), ",").map((r) => r.cells)).toEqual(rows);
  });
});
