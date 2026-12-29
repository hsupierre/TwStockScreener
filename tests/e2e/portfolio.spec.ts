import type { Page } from "@playwright/test";

import { expect, test } from "./member-fixture";

const holding = (page: Page, name: RegExp) =>
  page.getByRole("table", { name: "目前持股與未實現損益" }).getByRole("row", { name });
const number = (text: string | null) => Number((text ?? "").replace(/[^\d.-]/g, ""));

test("未登入：顯示登入提示", async ({ page }) => {
  await page.goto("/portfolio");
  await expect(page.getByText("登入後才能使用我的持倉")).toBeVisible();
});

test("個股頁記錄買進 → 核對損益 → 賣出 → 修改 → 刪除", async ({ page, member: _ }) => {
  await page.goto("/stocks/2330");
  await page.getByRole("button", { name: "記錄交易" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("成交日期").fill("2026-12-01");
  await dialog.getByLabel("股數").fill("1000");
  await dialog.getByLabel("成交價").fill("1000");
  await expect(dialog.getByLabel("手續費")).toHaveValue("1425");
  await dialog.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByText("已新增 台積電 的買進紀錄")).toBeVisible();

  await page.getByRole("button", { name: "會員選單" }).click();
  await page.getByRole("menuitem", { name: "我的持倉" }).click();
  await expect(page).toHaveURL(/\/portfolio$/);
  // 表格要在自己的框內捲動，不能把整頁撐寬
  const overflow = () =>
    page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  await expect(holding(page, /台積電/)).toBeVisible();
  expect(await overflow()).toBe(0);
  // 收盤價每天不同，從畫面上的現價重算一次
  const cells = holding(page, /台積電/).getByRole("cell");
  const close = number(await cells.nth(2).textContent());
  const value = close * 1000;
  const expected = value - Math.floor(value * 0.001425 + 1e-6) - Math.floor(value * 0.003 + 1e-6) - 1_001_425;
  expect(number(await cells.nth(4).textContent())).toBe(expected);

  // 賣超會被擋下；改成 400 股後成功
  await page.getByRole("button", { name: "記錄 台積電 的交易" }).click();
  await dialog.getByText("賣出", { exact: true }).click();
  await dialog.getByLabel("股數").fill("1001");
  await dialog.getByLabel("成交價").fill("1100");
  await dialog.getByRole("button", { name: "儲存" }).click();
  await expect(dialog.getByRole("alert")).toContainText("只持有 1,000 股");
  await dialog.getByLabel("股數").fill("400");
  await expect(dialog.getByLabel("證交稅")).toHaveValue("1320");
  await dialog.getByRole("button", { name: "儲存" }).click();
  // 440,000 − 627 − 1,320 − 400,570 = 37,483
  await expect(page.getByLabel("持倉總覽")).toContainText("+37,483");
  await expect(cells.nth(0)).toHaveText("600");

  await page.getByRole("button", { name: /^修改 .* 台積電 賣出$/ }).click();
  await dialog.getByLabel("股數").fill("1000");
  await dialog.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByText("目前沒有持股（已全部賣出）")).toBeVisible();

  await page.getByRole("button", { name: /^刪除 .* 台積電 賣出$/ }).click();
  await dialog.getByRole("button", { name: "刪除" }).click();
  await expect(cells.nth(0)).toHaveText("1,000");
  await page.reload();
  await expect(cells.nth(0)).toHaveText("1,000");
});

test("搜尋並記錄 ETF", async ({ page, member: _ }) => {
  await page.goto("/portfolio");
  await page.getByRole("button", { name: "新增第一筆交易" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox").fill("0050");
  await dialog.getByRole("option", { name: /元大台灣50/ }).click();
  await dialog.getByLabel("股數").fill("33");
  await dialog.getByLabel("成交價").fill("80");
  await expect(dialog.getByLabel("手續費")).toHaveValue("20");
  await dialog.getByRole("button", { name: "儲存" }).click();
  await expect(holding(page, /0050/)).toContainText("ETF");
  await expect(page.getByLabel("持倉總覽")).toContainText("成本 2,660");
});

test("股利：依除息資料試算 → 入帳 → 含息損益 → 刪除", async ({ page, member: _ }) => {
  await page.goto("/stocks/2330");
  await page.getByRole("button", { name: "記錄交易" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("成交日期").fill("2026-09-01");
  await dialog.getByLabel("股數").fill("1000");
  await dialog.getByLabel("成交價").fill("1000");
  await dialog.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByText("已新增 台積電 的買進紀錄")).toBeVisible();

  await page.goto("/portfolio");
  // 之後還會有新的除息，所以只核對最早的一筆
  const pending = page.getByRole("table", { name: "待確認股利" });
  const row = pending.getByRole("row", { name: /台積電/ }).last();
  const cells = row.getByRole("cell");
  await expect(cells.nth(1)).toHaveText("1,000");
  const perShare = number(await cells.nth(2).textContent());
  const cash = Math.floor(perShare * 1000 + 1e-6).toLocaleString("en-US");
  await expect(cells.nth(4)).toHaveText(cash);
  await row.getByRole("button", { name: /^入帳/ }).click();
  await expect(page.getByText("已入帳 台積電 的股利")).toBeVisible();
  await expect(page.getByLabel("持倉總覽")).toContainText(`現金股利${cash}`);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
  ).toBe(0);

  await page.reload();
  await page.getByRole("button", { name: /^刪除 .* 台積電 股利$/ }).click();
  await dialog.getByRole("button", { name: "刪除" }).click();
  await expect(page.getByText("還沒有股利紀錄")).toBeVisible();
  await expect(pending.getByRole("row", { name: /台積電/ }).first()).toBeVisible();
});
