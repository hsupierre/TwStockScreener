import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { BetaDialog } from "./beta-dialog";

const links = {
  groupUrl: "https://groups.google.com/g/appstest2026",
  testingUrl: "https://play.google.com/apps/testing/com.hsupierre.xiangqi",
};

describe("BetaDialog", () => {
  it("點「加入封測」顯示三個步驟，連結另開新視窗", async () => {
    const user = userEvent.setup();
    render(<BetaDialog app="棋類對弈" links={links} />);
    await user.click(screen.getByRole("button", { name: "加入封測" }));

    const dialog = screen.getByRole("dialog", { name: "加入「棋類對弈」封閉測試" });
    expect(within(dialog).getAllByRole("listitem")).toHaveLength(3);
    expect(within(dialog).getByText(/手機 Play 商店登入的同一個 Google 帳號/)).toBeInTheDocument();

    const group = within(dialog).getByRole("link", { name: /開啟群組/ });
    expect(group).toHaveAttribute("href", links.groupUrl);
    expect(group).toHaveAttribute("target", "_blank");
    expect(group).toHaveAttribute("rel", "noopener noreferrer");
    expect(within(dialog).getByRole("link", { name: /開啟測試頁面/ })).toHaveAttribute(
      "href",
      links.testingUrl,
    );
  });
});
