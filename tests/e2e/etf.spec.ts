import { expect, test } from "./member-fixture";

const noOverflow = "document.documentElement.scrollWidth - document.documentElement.clientWidth";

test("選股找不到 0050 → ETF 專區 → ETF 頁", async ({ page }) => {
  await page.goto("/screener?q=0050");
  await page.getByRole("link", { name: "到 ETF 專區搜尋「0050」" }).click();
  await expect(page).toHaveURL(/\/etfs\?q=0050$/);
  const table = page.getByRole("table", { name: "ETF 列表" });
  await expect(table.getByRole("rowheader")).toHaveCount(1);
  expect(await page.evaluate(noOverflow)).toBe(0);

  await table.getByRole("link", { name: /元大台灣50/ }).click();
  await expect(page).toHaveURL(/\/etfs\/0050$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("元大台灣50");
  await expect(page.getByRole("table", { name: "年度合計" })).toContainText("2025");
  await expect(page.getByText(/2025-06-18（1 拆 4）/)).toBeVisible();
  await expect(page.getByText("日 K 線圖是會員功能")).toBeVisible();
  expect(await page.evaluate(noOverflow)).toBe(0);
});

test("ETF 列表：全部顯示、類型篩選與排序", async ({ page }) => {
  await page.goto("/etfs");
  const rows = page.getByRole("table", { name: "ETF 列表" }).getByRole("rowheader");
  await expect.poll(() => rows.count()).toBeGreaterThan(300);
  await page.getByRole("button", { name: "債券" }).click();
  await expect(page).toHaveURL(/type=bond/);
  await expect(page.getByRole("cell", { name: "股票與其他" })).toHaveCount(0);
  await page.getByRole("button", { name: "近一年殖利率" }).click();
  await expect(page).toHaveURL(/s=dividendYield\.desc/);
});

test("不存在的 ETF 回傳 404", async ({ page }) => {
  expect((await page.goto("/etfs/00999Z"))?.status()).toBe(404);
});

test("會員：ETF 的 K 線圖，加入自選股後與個股分開顯示", async ({ page, member: _ }) => {
  await page.goto("/etfs/0050");
  const chart = page.getByRole("img", { name: /個交易日的日 K 線與成交量/ });
  await expect.poll(async () => chart.locator(".recharts-bar-rectangle rect").count()).toBeGreaterThan(40);
  await page.getByRole("button", { name: "加入自選" }).click();
  await expect(page.getByText("已將 元大台灣50 加入自選股")).toBeVisible(); // 按鈕會先變色，通知才代表已儲存
  await page.goto("/stocks/2330");
  await page.getByRole("button", { name: "加入自選" }).click();
  await expect(page.getByText("已將 台積電 加入自選股")).toBeVisible();

  await page.goto("/watchlist");
  await expect(page.getByRole("region", { name: "個股" }).getByRole("row", { name: /2330/ })).toBeVisible();
  const etfs = page.getByRole("region", { name: "ETF" });
  await expect(etfs.getByRole("link", { name: /0050/ })).toHaveAttribute("href", "/etfs/0050");
  expect(await page.evaluate(noOverflow)).toBe(0);
  await etfs.getByRole("button", { name: "將 元大台灣50 移出自選股" }).click();
  await expect(etfs).toHaveCount(0);
  await expect(page.getByRole("region", { name: "個股" })).toBeVisible();
});
