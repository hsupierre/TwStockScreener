import { readFile } from "node:fs/promises";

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

test("匯入 CSV（Big5）→ 補上 ETF 分割 → 匯出 → 再匯入時略過", async ({ page, member: _ }) => {
  // 「日期,代號,買賣,股數,成交價」；0050 少了開頭的 0（Excel 存檔的結果），民國年
  const header = Buffer.from("a4e9b4c12ca54eb8b92cb652bde62caad1bcc62ca6a8a5e6bbf9", "hex");
  const rows = Buffer.concat([
    Buffer.from("\r\n114/01/02,50,"),
    Buffer.from("b652", "hex"),
    Buffer.from(",1000,190\r\n115/01/05,2330,"),
    Buffer.from("b652", "hex"),
    Buffer.from(",1000,1500\r\n"),
  ]);
  const overflow = () =>
    page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

  await page.goto("/portfolio");
  await page.getByRole("button", { name: "匯入 CSV" }).click();
  const dialog = page.getByRole("dialog");
  const choose = (buffer: Buffer) =>
    dialog.getByLabel("選擇 CSV 檔").setInputFiles({ name: "trades.csv", mimeType: "text/csv", buffer });
  await choose(Buffer.concat([header, rows]));
  await expect(dialog.getByText(/已補上增加的 3,000 股/)).toBeVisible();
  expect(await overflow()).toBe(0);
  await dialog.getByRole("button", { name: "匯入 3 筆" }).click();
  await expect(page.getByText("已匯入 3 筆交易")).toBeVisible();
  await expect(holding(page, /0050/).getByRole("cell").first()).toHaveText("4,000");
  expect(await overflow()).toBe(0);

  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "匯出 CSV" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/^交易紀錄_\d{8}\.csv$/);
  const exported = await readFile(await download.path());
  await page.getByRole("button", { name: "匯入 CSV" }).click();
  await choose(exported);
  await expect(dialog.getByText(/3 筆和現有交易相同/)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "匯入 0 筆" })).toBeDisabled();
});

test("資產走勢：和大盤比較、切換期間與市值", async ({ page, member: _ }) => {
  await page.goto("/portfolio");
  await page.getByRole("button", { name: "匯入 CSV" }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("textbox")
    .fill("日期,代號,買賣,股數,成交價\n2025/01/02,0050,買,1000,190\n2026/09/01,2330,買,100,2300");
  await dialog.getByRole("button", { name: "讀取貼上的內容" }).click();
  await dialog.getByRole("button", { name: "匯入 3 筆" }).click();

  const section = page.getByRole("region", { name: "資產走勢" });
  const stats = section.getByLabel("期間報酬率");
  await expect(stats).toContainText(/我的持倉[+-]?[\d.]+%大盤（含股利）[+-]?[\d.]+%差距[+-]?[\d.]+ 個百分點/);
  const all = await stats.textContent();
  await section.getByRole("button", { name: "3 個月" }).click();
  await expect(stats).not.toHaveText(all!);
  await expect(section.locator(".recharts-line-curve")).toHaveCount(2);

  await section.getByRole("button", { name: "市值" }).click();
  await expect(section.getByRole("img", { name: /^市值與成本走勢/ })).toBeVisible();
  // 最後一天的市值要和上方的總市值相同
  const chart = section.locator(".recharts-surface").last();
  await chart.scrollIntoViewIfNeeded(); // 滑鼠只能移到可視範圍內
  const box = (await chart.boundingBox())!;
  // 圖表右邊距是 8px；手機上一天只有約 1px，要剛好對準最後一天
  await page.mouse.move(box.x + box.width - 8, box.y + box.height / 2);
  const total = number(await page.getByLabel("持倉總覽").locator("dd").first().textContent());
  await expect(section.locator(".recharts-tooltip-wrapper")).toContainText(
    `市值${total.toLocaleString("en-US")} 元`,
  );
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
  ).toBe(0);
});
