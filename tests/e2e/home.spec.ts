import { expect, test } from "@playwright/test";

test.describe("首頁", () => {
  test("顯示標題、策略模板入口與免責聲明", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle(/台股選股/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("基本面");
    const presets = page.getByRole("region", { name: "從策略模板開始" });
    for (const name of ["存股", "價值", "成長", "財務體質"]) {
      await expect(presets.getByRole("link", { name: new RegExp(name) })).toBeVisible();
    }
    await expect(page.getByRole("link", { name: "開始選股" })).toHaveAttribute("href", "/screener");
    await expect(page.getByRole("contentinfo")).toContainText("不構成任何投資建議");
  });

  test("大盤指數：顯示收盤、漲跌與日期，移到走勢圖上顯示當天數值", async ({ page }) => {
    await page.goto("/");
    const section = page.getByRole("region", { name: "大盤指數" });
    for (const name of ["加權指數", "櫃買指數"]) {
      const card = section.getByRole("article", { name });
      await expect(card).toContainText(/[\d,]+\.\d{2}/);
      await expect(card).toContainText(/成交 [\d,.]+ [億兆]/);
      await expect(card).toContainText("近 3 個月");
      await card.getByRole("img").hover();
      await expect(card).toContainText(/\d{4}-\d{2}-\d{2}/);
      await expect(card).not.toContainText("近 3 個月");
    }
    await expect(section).toContainText(/\d{4}-\d{2}-\d{2} 收盤/);
  });

  test("不存在的頁面回傳 404", async ({ page }) => {
    const res = await page.goto("/this-page-does-not-exist");
    expect(res?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "找不到這個頁面" })).toBeVisible();
  });

  test("回應帶有安全性標頭", async ({ request }) => {
    const res = await request.get("/");
    expect(res.headers()["x-content-type-options"]).toBe("nosniff");
    expect(res.headers()["x-frame-options"]).toBe("DENY");
    expect(res.headers()["x-powered-by"]).toBeUndefined();
  });
});
