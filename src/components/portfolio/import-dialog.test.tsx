import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fake } from "@/test/fake-supabase";

import { PortfolioView } from "./portfolio-view";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const { toast } = await import("sonner");

const CSV = `成交日期,代號,買賣,股數,成交價,手續費,證交稅
2025/01/02,50,買,1000,190,270,0
2026/01/05,2330,買,1000,1000,1425,0
2026/01/06,9999,買,1000,10,20,0`;

beforeEach(() => {
  fake.session = { user: { id: "alice", user_metadata: {} } } as never;
  fake.tables.security_quotes = [
    { code: "2330", name: "台積電", kind: "stock", close: 1100, change: 10, price_date: "2026-12-28" },
    { code: "0050", name: "元大台灣50", kind: "etf", close: 90, change: 1, price_date: "2026-12-28" },
  ];
  fake.tables.etf_splits = [{ code: "0050", trade_date: "2025-06-18", ratio: 4 }];
});

async function open(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: "匯入 CSV" }));
  return screen.getByRole("dialog", { name: "匯入交易" });
}

describe("匯入交易", () => {
  it("選檔 → 預覽 → 匯入；再匯入一次會略過", async () => {
    const user = userEvent.setup();
    render(<PortfolioView />);
    const file = new File([CSV], "trades.csv", { type: "text/csv" });
    let dialog = await open(user);
    await user.upload(within(dialog).getByLabelText("選擇 CSV 檔"), file);
    expect(await within(dialog).findByText(/^第 4 列/)).toHaveTextContent("找不到「9999」");
    expect(dialog).toHaveTextContent("元大台灣50 在 2025-06-18 分割（1 拆 4），已補上增加的 3,000 股");
    expect(fake.tables.portfolio_transactions).toEqual([]); // 確認前不寫入
    await user.click(within(dialog).getByRole("button", { name: "匯入 3 筆" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(toast.success).toHaveBeenCalledWith("已匯入 3 筆交易");
    // 4,000 × 90 + 1,000 × 1,100
    expect(await screen.findByLabelText("持倉總覽")).toHaveTextContent("總市值1,460,000");
    const at = fake.tables.portfolio_transactions!.map((t) => t.created_at);
    expect(new Set(at).size).toBe(3);

    dialog = await open(user);
    await user.upload(within(dialog).getByLabelText("選擇 CSV 檔"), file);
    expect(await within(dialog).findByText(/2 筆和現有交易相同/)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "匯入 0 筆" })).toBeDisabled();
  });

  it("貼上內容；格式不對時說明原因；資料庫錯誤時不關閉", async () => {
    const user = userEvent.setup();
    render(<PortfolioView />);
    const dialog = await open(user);
    const paste = (value: string) => {
      fireEvent.change(within(dialog).getByRole("textbox"), { target: { value } });
      return user.click(within(dialog).getByRole("button", { name: "讀取貼上的內容" }));
    };
    await paste("日期\t代號\n2026/1/5\t2330");
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("買賣、股數、成交價");
    await paste("日期\t代號\t買賣\t股數\t成交價\n2026/1/5\t2330\t買\t1000\t1000");
    expect(await within(dialog).findByText(/依你的手續費設定試算/)).toBeInTheDocument();
    fake.nextError = { message: "limit", hint: "member_limit" };
    await user.click(within(dialog).getByRole("button", { name: "匯入 1 筆" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("最多 2,000 筆");
    expect(fake.tables.portfolio_transactions).toEqual([]);
  });
});
