import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { describe, expect, it } from "vitest";

import type { EtfRow } from "@/lib/etf";

import { EtfList } from "./etf-list";

const base = { market: "twse", tradeDate: "2026-12-30", volume: 1_234_000 };
const ROWS: EtfRow[] = [
  {
    ...base,
    code: "0050",
    name: "元大台灣50",
    close: 91.5,
    change: 0.7,
    changePct: 0.77,
    tradeValue: 7e9,
    cash12m: 1.6,
    payments12m: 2,
    dividendYield: 1.75,
  },
  {
    ...base,
    code: "0056",
    name: "元大高股息",
    close: 38,
    change: -0.1,
    changePct: -0.26,
    tradeValue: 2e9,
    cash12m: 3.2,
    payments12m: 4,
    dividendYield: 8.42,
  },
  {
    ...base,
    code: "00632R",
    name: "元大台灣50反1",
    close: 20,
    change: 0,
    changePct: 0,
    tradeValue: 3e9,
    cash12m: 0,
    payments12m: 0,
    dividendYield: 0,
  },
];

const setup = (searchParams = "") =>
  render(
    <NuqsTestingAdapter searchParams={searchParams} hasMemory>
      <EtfList rows={ROWS} />
    </NuqsTestingAdapter>,
  );
const codes = () =>
  screen
    .queryAllByRole("rowheader")
    .map((h) => within(h).getByRole("link").getAttribute("href")!.replace("/etfs/", ""));

describe("EtfList", () => {
  it("預設依成交金額排序；沒有配息的顯示 —", () => {
    setup();
    expect(codes()).toEqual(["0050", "00632R", "0056"]);
    const cells = within(screen.getByRole("row", { name: /元大台灣50反1/ })).getAllByRole("cell");
    expect(cells.map((c) => c.textContent)).toEqual([
      "槓桿、反向",
      "20.00",
      "0.00%",
      "—",
      "—",
      "—",
      "1,234",
      "30.00",
    ]);
  });

  it("點表頭依殖利率排序，再點一次反向", async () => {
    setup();
    const button = screen.getByRole("button", { name: "近一年殖利率" });
    await userEvent.click(button);
    expect(codes()).toEqual(["0056", "0050", "00632R"]);
    await userEvent.click(button);
    expect(codes()).toEqual(["00632R", "0050", "0056"]);
  });

  it("從網址帶入搜尋文字；類型篩選；沒有結果時說明收錄範圍", async () => {
    setup("?q=台灣50");
    expect(codes()).toEqual(["0050", "00632R"]);
    await userEvent.click(screen.getByRole("button", { name: "槓桿、反向" }));
    expect(codes()).toEqual(["00632R"]);
    await userEvent.click(screen.getByRole("button", { name: "期貨" }));
    expect(screen.getByText("沒有符合條件的 ETF")).toBeInTheDocument();
  });
});
