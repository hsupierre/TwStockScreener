import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import { fake } from "@/test/fake-supabase";

import { PortfolioView } from "./portfolio-view";

const DATES = ["2026-06-01", "2026-09-29", "2026-10-01", "2026-12-28"];
const closes = (values: number[]) => ({
  data: [{ code: "2330", dates: DATES, closes: values }],
  error: null,
});

// Recharts 第一次載入較久，先載入才不會超過 findBy 的等待時間
beforeAll(async () => {
  await import("./history-charts");
}, 30_000);

beforeEach(() => {
  fake.session = { user: { id: "alice", user_metadata: {} } } as never;
  fake.tables.security_quotes = [
    { code: "2330", name: "台積電", kind: "stock", close: 120, change: 0, price_date: "2026-12-28" },
  ];
  fake.tables.portfolio_transactions = [
    {
      id: "1",
      user_id: "alice",
      code: "2330",
      side: "buy",
      trade_date: "2026-05-04",
      shares: 1000,
      price: 90,
      fee: 0,
      tax: 0,
      note: "",
      created_at: "2026-05-04",
    },
  ];
  fake.tables.market_indices = DATES.map((trade_date, i) => ({
    market: "twse",
    trade_date,
    return_close: 100 + i * 10,
  }));
});

const section = () => screen.findByRole("region", { name: "資產走勢" });

describe("資產走勢", () => {
  it("和大盤比較；切換期間後重新從 0% 計算；切換成市值", async () => {
    fake.rpc.mockResolvedValue(closes([80, 100, 100, 120]));
    const user = userEvent.setup();
    render(<PortfolioView />);
    const area = await section();
    const stats = await within(area).findByLabelText("期間報酬率");
    expect(stats).toHaveTextContent("我的持倉+50.00%大盤（含股利）+30.00%差距+20.00 個百分點");
    expect(fake.rpc).toHaveBeenCalledWith("portfolio_closes", { codes: ["2330"], since: "2026-05-04" });
    expect(
      await within(area).findByRole("img", { name: /^累積報酬率走勢，2026-06-01 到 2026-12-28/ }),
    ).toBeInTheDocument();

    await user.click(within(area).getByRole("button", { name: "3 個月" }));
    expect(stats).toHaveTextContent("我的持倉+20.00%大盤（含股利）+18.18%");
    await user.click(within(area).getByRole("button", { name: "市值" }));
    expect(await within(area).findByRole("img", { name: /^市值與成本走勢/ })).toBeInTheDocument();
  });

  it("讀取失敗可以重試，不影響其他內容；資料不足時說明", async () => {
    fake.rpc.mockResolvedValueOnce({ data: null, error: { message: "x" } });
    fake.rpc.mockResolvedValue({ data: [], error: null });
    const user = userEvent.setup();
    render(<PortfolioView />);
    const area = await section();
    await user.click(await within(area).findByRole("button", { name: "重試" }));
    await waitFor(() => expect(area).toHaveTextContent("資料還不夠"));
    expect(screen.getByLabelText("持倉總覽")).toHaveTextContent("總市值120,000");
  });
});
