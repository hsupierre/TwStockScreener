import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { fake } from "@/test/fake-supabase";
import { routerMock } from "@/test/navigation";

import { PortfolioView } from "./portfolio-view";
import { TradeButton } from "./trade-button";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const { toast } = await import("sonner");

const QUOTES = [
  { code: "2330", name: "台積電", kind: "stock", close: 1100, change: 10, price_date: "2026-12-28" },
  { code: "00679B", name: "元大美債20年", kind: "etf", close: 26, change: -0.1, price_date: "2026-12-28" },
];
const BUY = {
  id: "buy-1",
  user_id: "alice",
  code: "2330",
  side: "buy",
  trade_date: "2026-01-02",
  shares: 1000,
  price: 1000,
  fee: 1425,
  tax: 0,
  note: "",
  created_at: "2026-01-02T00:00:00Z",
};

function signIn(transactions: object[] = []) {
  fake.session = { user: { id: "alice", user_metadata: {} } } as never;
  fake.tables.security_quotes = QUOTES.map((q) => ({ ...q }));
  fake.tables.portfolio_transactions = transactions.map((t) => ({ ...t }));
}

async function pick(
  user: ReturnType<typeof userEvent.setup>,
  dialog: HTMLElement,
  text: string,
  name: RegExp,
) {
  await user.type(within(dialog).getByRole("combobox"), text);
  await user.click(await within(dialog).findByRole("option", { name }));
}

describe("PortfolioView", () => {
  it("未登入顯示登入提示", async () => {
    render(<PortfolioView />);
    expect(await screen.findByText("登入後才能使用我的持倉")).toBeInTheDocument();
  });

  it("總覽與持股：未實現損益扣除賣出費用", async () => {
    signIn([BUY]);
    render(<PortfolioView />);
    const summary = await screen.findByLabelText("持倉總覽");
    expect(summary).toHaveTextContent("總市值1,100,000成本 1,001,425");
    expect(summary).toHaveTextContent("未實現損益+93,708+9.36%");
    expect(summary).toHaveTextContent("當日損益+10,0002026-12-28");
    const row = within(screen.getByRole("table", { name: "目前持股與未實現損益" })).getByRole("row", {
      name: /台積電/,
    });
    expect(row).toHaveTextContent("1,001.43");
    expect(within(row).getByRole("link")).toHaveAttribute("href", "/stocks/2330");
  });

  it("新增第一筆：搜尋 ETF、試算、儲存", async () => {
    signIn();
    const user = userEvent.setup();
    render(<PortfolioView />);
    await user.click(await screen.findByRole("button", { name: "新增第一筆交易" }));
    const dialog = screen.getByRole("dialog", { name: "新增交易" });
    await user.click(within(dialog).getByRole("button", { name: "儲存" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("請選擇股票");

    await pick(user, dialog, "美債", /00679B/);
    await user.type(within(dialog).getByLabelText("股數"), "10000");
    await user.type(within(dialog).getByLabelText("成交價"), "25");
    expect(within(dialog).getByText("= 10 張")).toBeInTheDocument();
    expect(within(dialog).getByLabelText("手續費")).toHaveValue("356"); // 250,000 × 0.1425% = 356.25
    expect(dialog).toHaveTextContent("應付金額250,356 元");
    // 債券 ETF 賣出免證交稅
    await user.click(within(dialog).getByRole("radio", { name: "賣出" }));
    expect(within(dialog).getByLabelText("證交稅")).toHaveValue("0");
    await user.click(within(dialog).getByRole("button", { name: "儲存" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("只持有 0 股");
    await user.click(within(dialog).getByRole("radio", { name: "買進" }));
    await user.click(within(dialog).getByRole("button", { name: "儲存" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(toast.success).toHaveBeenCalledWith("已新增 元大美債20年 的買進紀錄");
    expect(await screen.findByLabelText("持倉總覽")).toHaveTextContent("總市值260,000");
    expect(fake.tables.portfolio_transactions).toMatchObject([{ code: "00679B", fee: 356, tax: 0 }]);
  });

  it("修改：保留原本的手續費，可以重新試算；刪除", async () => {
    signIn([{ ...BUY, fee: 855 }]);
    const user = userEvent.setup();
    render(<PortfolioView />);
    await user.click(await screen.findByRole("button", { name: "修改 2026-01-02 台積電 買進" }));
    const dialog = screen.getByRole("dialog", { name: "修改交易" });
    expect(within(dialog).getByLabelText("手續費")).toHaveValue("855");
    await user.click(within(dialog).getByRole("button", { name: "重新試算手續費" }));
    expect(within(dialog).getByLabelText("手續費")).toHaveValue("1425");
    const shares = within(dialog).getByLabelText("股數");
    await user.clear(shares);
    await user.type(shares, "2,000");
    await user.click(within(dialog).getByRole("button", { name: "儲存" }));
    await waitFor(() =>
      expect(fake.tables.portfolio_transactions).toMatchObject([{ shares: 2000, fee: 2850 }]),
    );

    await user.click(await screen.findByRole("button", { name: "刪除 2026-01-02 台積電 買進" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "刪除" }));
    expect(await screen.findByText("還沒有交易紀錄")).toBeInTheDocument();
  });

  it("手續費設定：以折數輸入，未實現損益跟著更新", async () => {
    signIn([BUY]);
    const user = userEvent.setup();
    render(<PortfolioView />);
    await user.click(await screen.findByRole("button", { name: "手續費設定" }));
    const zhe = screen.getByLabelText("手續費折扣（折）");
    expect(zhe).toHaveValue("10");
    await user.clear(zhe);
    await user.type(zhe, "2.8");
    await user.click(screen.getByRole("button", { name: "儲存" }));
    await waitFor(() => expect(fake.tables.portfolio_settings).toMatchObject([{ fee_discount: 0.28 }]));
    // 賣出手續費 1567 → 438（1,100,000 × 0.1425% × 0.28 = 438.9）
    await waitFor(() => expect(screen.getByLabelText("持倉總覽")).toHaveTextContent("+94,837"));
  });
});

describe("股利", () => {
  const EVENTS = [
    { code: "2330", trade_date: "2026-03-17", cash_dividend: 6, stock_per_1000: 0 },
    { code: "2330", trade_date: "2026-06-11", cash_dividend: 7.5, stock_per_1000: 0 },
    { code: "2330", trade_date: "2025-12-11", cash_dividend: 5, stock_per_1000: 0 }, // 買進之前
  ];
  const pending = () => screen.queryByRole("table", { name: "待確認股利" });
  const records = () => screen.findByRole("table", { name: "股利紀錄，新的在前" });

  it("全部入帳 → 含息損益更新 → 刪除後重新出現", async () => {
    signIn([BUY]);
    fake.tables.ex_rights = EVENTS;
    const user = userEvent.setup();
    render(<PortfolioView />);
    await user.click(await screen.findByRole("button", { name: "全部入帳（2 筆）" }));
    await waitFor(() => expect(pending()).not.toBeInTheDocument());
    expect(fake.tables.portfolio_dividends).toMatchObject([
      { ex_date: "2026-06-11", shares: 1000, cash: 7500, stock_shares: 0 },
      { ex_date: "2026-03-17", shares: 1000, cash: 6000, stock_shares: 0 },
    ]);
    const summary = screen.getByLabelText("持倉總覽");
    expect(summary).toHaveTextContent("現金股利13,500");
    expect(summary).toHaveTextContent("含息總損益+107,208"); // 93,708 + 13,500

    await user.click(within(await records()).getByRole("button", { name: "刪除 2026-03-17 台積電 股利" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "刪除" }));
    expect(await screen.findByRole("button", { name: "入帳 2026-03-17 台積電" })).toBeInTheDocument();
  });

  it("修改成實際入帳金額；略過", async () => {
    signIn([BUY]);
    fake.tables.ex_rights = EVENTS;
    const user = userEvent.setup();
    render(<PortfolioView />);
    await user.click(await screen.findByRole("button", { name: "修改後入帳 2026-06-11 台積電" }));
    const dialog = screen.getByRole("dialog", { name: "確認股利" });
    expect(within(dialog).getByText("除權息前持有 1,000 股")).toBeInTheDocument();
    const cash = within(dialog).getByLabelText("現金股利（元）");
    expect(cash).toHaveValue("7500");
    await user.clear(cash);
    await user.type(cash, "7490");
    await user.click(within(dialog).getByRole("button", { name: "入帳" }));
    await waitFor(() => expect(fake.tables.portfolio_dividends).toMatchObject([{ cash: 7490 }]));

    await user.click(await screen.findByRole("button", { name: "略過 2026-03-17 台積電" }));
    expect(await screen.findByText("已略過")).toBeInTheDocument();
    expect(pending()).not.toBeInTheDocument();
  });

  it("交易修改後持股不同：提示並可以套用新的試算", async () => {
    signIn([{ ...BUY, shares: 2000 }]);
    fake.tables.ex_rights = EVENTS.slice(0, 1);
    fake.tables.portfolio_dividends = [
      {
        id: "d1",
        user_id: "alice",
        code: "2330",
        ex_date: "2026-03-17",
        shares: 1000,
        cash: 6000,
        stock_shares: 0,
        note: "",
      },
    ];
    const user = userEvent.setup();
    render(<PortfolioView />);
    expect(await screen.findByText("目前為 2,000 股，請確認")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "修改 2026-03-17 台積電 股利" }));
    await user.click(screen.getByRole("button", { name: "套用" }));
    await user.click(screen.getByRole("button", { name: "儲存" }));
    await waitFor(() => expect(screen.queryByText("目前為 2,000 股，請確認")).not.toBeInTheDocument());
    expect(fake.tables.portfolio_dividends).toMatchObject([{ shares: 2000, cash: 12000 }]);
  });

  it("手動新增；同一天重複會被擋下", async () => {
    signIn([BUY]);
    const user = userEvent.setup();
    render(<PortfolioView />);
    for (const attempt of [1, 2]) {
      await user.click(await screen.findByRole("button", { name: "新增股利" }));
      const dialog = screen.getByRole("dialog", { name: "新增股利" });
      await pick(user, dialog, "2330", /2330/);
      fireEvent.change(within(dialog).getByLabelText("除權息日"), { target: { value: "2026-09-16" } });
      await user.type(within(dialog).getByLabelText("現金股利（元）"), "100");
      await user.click(within(dialog).getByRole("button", { name: "入帳" }));
      if (attempt === 1) await waitFor(() => expect(dialog).not.toBeInTheDocument());
      else expect(await within(dialog).findByRole("alert")).toHaveTextContent("已經有股利紀錄");
    }
  });

  it("刪除配股會造成賣超時擋下", async () => {
    signIn([BUY, { ...BUY, id: "sell-1", side: "sell", trade_date: "2026-09-01", shares: 1100 }]);
    fake.tables.portfolio_dividends = [
      {
        id: "d1",
        user_id: "alice",
        code: "2330",
        ex_date: "2026-08-03",
        shares: 1000,
        cash: 0,
        stock_shares: 100,
        note: "",
      },
    ];
    const user = userEvent.setup();
    render(<PortfolioView />);
    await user.click(within(await records()).getByRole("button", { name: "刪除 2026-08-03 台積電 股利" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "刪除" }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("請先處理賣出紀錄")),
    );
    expect(fake.tables.portfolio_dividends).toHaveLength(1);
  });
});

describe("TradeButton（個股頁）", () => {
  it("未登入導向登入頁", async () => {
    window.history.replaceState(null, "", "/stocks/2330");
    const user = userEvent.setup();
    render(<TradeButton code="2330" name="台積電" />);
    const button = screen.getByRole("button", { name: "記錄交易" });
    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);
    expect(routerMock.push).toHaveBeenCalledWith("/login?next=%2Fstocks%2F2330");
    window.history.replaceState(null, "", "/");
  });

  it("登入後開啟表單，已帶入股票", async () => {
    signIn();
    const user = userEvent.setup();
    render(<TradeButton code="2330" name="台積電" />);
    const button = screen.getByRole("button", { name: "記錄交易" });
    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);
    const dialog = await screen.findByRole("dialog", { name: "新增交易" });
    expect(await within(dialog).findByText("台積電")).toBeInTheDocument();
  });
});
