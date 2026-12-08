import { describe, expect, it } from "vitest";

import { buildRanking, RANKING_BY_SLUG, RANKINGS, rankingScreenerHref } from "./rankings";
import { METRICS } from "./screener/metrics";
import type { StockRow } from "./screener/types";
import { makeRow as baseRow } from "./screener/test-utils";

const makeRow = (p: Partial<StockRow> & Pick<StockRow, "code">) => baseRow({ name: p.code, ...p });

const B = 1e8; // 1 億

describe("RANKINGS", () => {
  it("slug 不重複，欄位都是選股器的指標", () => {
    const slugs = RANKINGS.map((r) => r.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    const keys = new Set(METRICS.map((m) => m.key));
    for (const r of RANKINGS) {
      expect(keys.has(r.metric)).toBe(true);
      for (const c of r.columns) expect(keys.has(c)).toBe(true);
      expect(r.columns).not.toContain(r.metric);
    }
  });
});

describe("buildRanking", () => {
  const def = RANKING_BY_SLUG["high-dividend-yield"]!;

  it("套用門檻（市值、連續配息）、排除沒有資料的股票，依殖利率由高到低", () => {
    const rows = [
      makeRow({ code: "1111", dividend_yield: 5, dividend_streak_years: 10, market_cap: 100 * B }),
      makeRow({ code: "2222", dividend_yield: 8, dividend_streak_years: 10, market_cap: 10 * B }), // 市值太小
      makeRow({ code: "3333", dividend_yield: 9, dividend_streak_years: 1, market_cap: 100 * B }), // 配息年數不足
      makeRow({ code: "4444", dividend_yield: null, dividend_streak_years: 10, market_cap: 100 * B }),
      makeRow({ code: "5555", dividend_yield: 6, dividend_streak_years: 3, market_cap: 60 * B }),
    ];
    expect(buildRanking(rows, def).map((r) => r.code)).toEqual(["5555", "1111"]);
  });

  it("指標相同時依市值由大到小；只取前 limit 名", () => {
    const streak = RANKING_BY_SLUG["revenue-growth-streak"]!;
    const rows = [
      makeRow({ code: "1111", revenue_growth_months: 20, market_cap: 60 * B }),
      makeRow({ code: "2222", revenue_growth_months: 20, market_cap: 900 * B }),
      makeRow({ code: "3333", revenue_growth_months: 25, market_cap: 70 * B }),
    ];
    expect(buildRanking(rows, streak).map((r) => r.code)).toEqual(["3333", "2222", "1111"]);
    expect(buildRanking(rows, streak, 1).map((r) => r.code)).toEqual(["3333"]);
  });

  it("跌幅排行由低到高，只列下跌且成交量足夠的股票", () => {
    const losers = RANKING_BY_SLUG["top-losers"]!;
    const rows = [
      makeRow({ code: "1111", change_pct: -9.9, volume: 100_000 }), // 100 張：太少
      makeRow({ code: "2222", change_pct: -3, volume: 800_000 }),
      makeRow({ code: "3333", change_pct: -7, volume: 2_000_000 }),
      makeRow({ code: "4444", change_pct: 2, volume: 2_000_000 }),
    ];
    expect(buildRanking(rows, losers).map((r) => r.code)).toEqual(["3333", "2222"]);
  });
});

describe("排除極端值（2026-12 實際資料）", () => {
  it("殖利率超過 30%（5314 世紀* 交易所公布 167.74%）不列入", () => {
    const rows = [
      makeRow({ code: "5314", dividend_yield: 167.74, dividend_streak_years: 3, market_cap: 232 * B }),
      makeRow({ code: "2528", dividend_yield: 17.34, dividend_streak_years: 5, market_cap: 86 * B }),
    ];
    expect(buildRanking(rows, RANKING_BY_SLUG["high-dividend-yield"]!).map((r) => r.code)).toEqual(["2528"]);
  });

  it("營收、EPS 年增超過 500%（基期接近 0）不列入", () => {
    const revenue = [
      makeRow({ code: "2505", revenue_yoy: 110_081.1, market_cap: 100 * B }),
      makeRow({ code: "2383", revenue_yoy: 80, market_cap: 100 * B }),
    ];
    expect(buildRanking(revenue, RANKING_BY_SLUG["revenue-growth"]!).map((r) => r.code)).toEqual(["2383"]);
    const eps = [
      makeRow({ code: "3006", eps_yoy: 73_820, eps_ttm: 3, market_cap: 100 * B }),
      makeRow({ code: "2330", eps_yoy: 50, eps_ttm: 80, market_cap: 100 * B }),
    ];
    expect(buildRanking(eps, RANKING_BY_SLUG["eps-growth"]!).map((r) => r.code)).toEqual(["2330"]);
  });
});

describe("rankingScreenerHref", () => {
  it("帶入相同的條件、排序與欄位", () => {
    const href = rankingScreenerHref(RANKING_BY_SLUG["high-dividend-yield"]!);
    const params = new URL(href, "https://x").searchParams;
    expect(params.get("dy")).toBe("0.01~30");
    expect(params.get("ds")).toBe("3~");
    expect(params.get("cap")).toBe("50~");
    expect(params.get("s")).toBe("dy.desc");
    expect(params.get("cols")?.split(",")[0]).toBe("dy");
  });
});
