import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { type IndexRow, type MarketIndex, toMarketIndex } from "@/lib/market-index";

import { MarketIndices } from "./market-indices";

const row = (market: string, trade_date: string, close: number, change: number, turnover = 0): IndexRow => ({
  market,
  trade_date,
  close,
  change,
  turnover,
});
// 由新到舊（與查詢相同）
const TWSE = toMarketIndex("twse", [
  row("twse", "2026-12-30", 39075.91, 301.47, 475_018_850_192),
  row("twse", "2026-12-29", 38774.44, -12.3),
  row("twse", "2026-12-28", 38786.74, 0),
])!;
const TPEX = toMarketIndex("tpex", [
  row("tpex", "2026-12-30", 299.96, -0.79, 153_530_483_000),
  row("tpex", "2026-12-29", 300.75, 1),
])!;

describe("toMarketIndex", () => {
  it("漲跌幅以前一日收盤計算；歷史改為由舊到新", () => {
    expect(TWSE.changePct).toBeCloseTo(0.7775, 4);
    expect(TWSE.history.map((p) => p.date)).toEqual(["2026-12-28", "2026-12-29", "2026-12-30"]);
    expect(toMarketIndex("twse", [])).toBeNull();
  });
});

describe("MarketIndices", () => {
  const card = (name: string) => screen.getByRole("article", { name });

  it("顯示收盤、紅漲綠跌、成交金額與日期", () => {
    render(<MarketIndices indices={[TWSE, TPEX]} />);
    expect(screen.getByText("2026-12-30 收盤")).toBeInTheDocument();
    expect(card("加權指數")).toHaveTextContent("39,075.91▲301.47（+0.78%）");
    expect(card("加權指數")).toHaveTextContent("成交 4,750 億");
    expect(within(card("加權指數")).getByText(/301\.47/)).toHaveClass("text-up");
    expect(card("櫃買指數")).toHaveTextContent("299.96▼0.79（-0.26%）");
    expect(card("櫃買指數")).toHaveTextContent("成交 1,535 億");
    expect(within(card("櫃買指數")).getByText(/0\.79/)).toHaveClass("text-down");
  });

  it("兩個市場日期不同時分別標示；沒有資料時不顯示", () => {
    const older: MarketIndex = { ...TPEX, date: "2026-12-29" };
    const { rerender, container } = render(<MarketIndices indices={[TWSE, older]} />);
    expect(card("加權指數")).toHaveTextContent("2026-12-30 收盤");
    expect(card("櫃買指數")).toHaveTextContent("2026-12-29 收盤");
    rerender(<MarketIndices indices={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("移到走勢圖上顯示當天數值，離開後恢復", () => {
    render(<MarketIndices indices={[TWSE]} />);
    const chart = screen.getByRole("img", { name: /加權指數近 3 個月走勢/ });
    vi.spyOn(chart, "getBoundingClientRect").mockReturnValue({ left: 100, width: 200 } as DOMRect);
    expect(card("加權指數")).toHaveTextContent("近 3 個月 38,774.44～39,075.91");
    fireEvent.pointerMove(chart, { clientX: 205 });
    expect(card("加權指數")).toHaveTextContent("2026-12-29 38,774.44");
    fireEvent.pointerMove(chart, { clientX: 20 });
    expect(card("加權指數")).toHaveTextContent("2026-12-28 38,786.74");
    fireEvent.pointerLeave(chart);
    expect(card("加權指數")).toHaveTextContent("近 3 個月");
  });
});
