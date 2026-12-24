// @vitest-environment node
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  comparePeers,
  INDUSTRY_SLUGS,
  industryHref,
  industryName,
  type IndustryStock,
  median,
} from "./industries";
import { makeRow } from "./screener/test-utils";

const stock = (code: string, partial: Partial<IndustryStock> = {}) =>
  makeRow({ code, name: code, ...partial });

describe("產業網址", () => {
  it("涵蓋 ETL 對照表的所有產業，網址不重複", () => {
    const source = readFileSync("etl/tw_etl/industry.py", "utf8");
    const names = [...source.matchAll(/^\s+"\d{2}": "([^"]+)"/gm)].map((m) => m[1]!);
    expect(names.length).toBeGreaterThan(30);
    expect(Object.keys(INDUSTRY_SLUGS).sort()).toEqual(names.sort());
    const slugs = Object.values(INDUSTRY_SLUGS);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const s of slugs) expect(s).toMatch(/^[a-z-]+$/);
  });

  it("名稱與網址互轉；沒有對應時回傳 null", () => {
    expect(industryHref("半導體業")).toBe("/industries/semiconductor");
    expect(industryName("semiconductor")).toBe("半導體業");
    expect(industryHref(null)).toBeNull();
    expect(industryHref("不存在")).toBeNull();
    // 不會誤抓到物件原型上的屬性
    expect(industryName("constructor")).toBeNull();
  });
});

describe("median", () => {
  it("忽略 null，偶數筆取中間兩個的平均", () => {
    expect(median([3, null, 1, 3430])).toBe(3);
    expect(median([1, 2, 3, 10])).toBe(2.5);
    expect(median([null])).toBeNull();
  });
});

describe("comparePeers", () => {
  // 市值由大到小為 1001、1002、…、1010
  const rows = Array.from({ length: 10 }, (_, i) =>
    stock(String(1001 + i), { market_cap: 1000 - i, pe: 10 + i, roe_ttm: i }),
  );
  const codes = (code: string) => comparePeers(rows, code)!.neighbors.map((n) => n.stock.code);

  it("取市值前後各 3 檔，靠近頭尾時仍補滿 7 檔", () => {
    expect(codes("1005")).toEqual(["1002", "1003", "1004", "1005", "1006", "1007", "1008"]);
    expect(codes("1001")).toEqual(["1001", "1002", "1003", "1004", "1005", "1006", "1007"]);
    expect(codes("1010")).toEqual(["1004", "1005", "1006", "1007", "1008", "1009", "1010"]);
    expect(comparePeers(rows, "1010")!.neighbors.at(-1)!.position).toBe(10);
  });

  it("同業不足 7 檔時全部列出", () => {
    expect(comparePeers(rows.slice(0, 3), "1002")!.neighbors).toHaveLength(3);
  });

  it("本益比由低到高排名，ROE 由高到低；同值同名次", () => {
    const tied = [
      stock("1", { market_cap: 3, pe: 8, roe_ttm: 5 }),
      stock("2", { market_cap: 2, pe: 8, roe_ttm: 20 }),
      stock("3", { market_cap: 1, pe: 30, roe_ttm: 5 }),
    ];
    const rank = (code: string, metric: string) =>
      comparePeers(tied, code)!.ranks.find((r) => r.metric === metric)!.rank;
    expect([rank("1", "pe"), rank("2", "pe"), rank("3", "pe")]).toEqual([1, 1, 3]);
    expect([rank("1", "roe_ttm"), rank("2", "roe_ttm"), rank("3", "roe_ttm")]).toEqual([2, 1, 2]);
  });

  it("沒有資料的指標不排名，也不計入總數", () => {
    const some = [stock("1", { market_cap: 2, pe: null }), stock("2", { market_cap: 1, pe: 12 })];
    expect(comparePeers(some, "1")!.ranks.find((r) => r.metric === "pe")).toMatchObject({
      rank: null,
      total: 1,
    });
  });

  it("沒有市值的股票排在最後；不在名單內或沒有同業時回傳 null", () => {
    const some = [stock("1", { market_cap: null }), stock("2", { market_cap: 1 })];
    expect(comparePeers(some, "2")!.neighbors.map((n) => n.stock.code)).toEqual(["2", "1"]);
    expect(comparePeers(rows, "9999")).toBeNull();
    expect(comparePeers([stock("1")], "1")).toBeNull();
  });
});
