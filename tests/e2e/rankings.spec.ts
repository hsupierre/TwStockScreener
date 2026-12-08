import { expect, test } from "@playwright/test";

// 使用真實資料。
test.describe("排行榜", () => {
  test("從 header 進入排行榜，每個排行都有前 3 名預覽", async ({ page, isMobile }) => {
    test.skip(isMobile, "手機版 header 的連結相同，只在桌機測一次");
    await page.goto("/");
    await page.getByRole("navigation", { name: "主選單" }).getByRole("link", { name: "排行榜" }).click();
    await expect(page).toHaveURL(/\/rankings$/);
    await expect(page.getByRole("heading", { level: 1, name: "台股排行榜" })).toBeVisible();
    for (const group of ["股利", "估值", "成長", "獲利與規模", "今日行情"]) {
      await expect(page.getByRole("heading", { level: 2, name: group })).toBeVisible();
    }
    const card = page.getByRole("link", { name: /高殖利率股票排行/ });
    await expect(card.getByRole("listitem")).toHaveCount(3);
  });

  test("排行頁：前 50 名、SEO 資訊，可以在選股器中打開相同條件", async ({ page }) => {
    await page.goto("/rankings/high-dividend-yield");
    await expect(page).toHaveTitle(/台股高殖利率股票排行（前 50 名）/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("台股高殖利率股票排行");
    const table = page.getByRole("table", { name: /台股高殖利率股票排行/ });
    await expect(table.locator("tbody tr")).toHaveCount(50);

    const jsonLd = await page.locator('script[type="application/ld+json"]').first().textContent();
    const list = JSON.parse(jsonLd!).find((x: { "@type": string }) => x["@type"] === "ItemList");
    expect(list.itemListElement).toHaveLength(50);
    expect(list.itemListElement[0].url).toMatch(/\/stocks\/\d{4}$/);

    await page.getByRole("link", { name: "在選股器中調整條件" }).click();
    await expect(page).toHaveURL(/\/screener\?.*dy=0\.01~30/);
    await expect(page).toHaveURL(/s=dy\.desc/);
  });

  test("不存在的排行回傳 404；sitemap 列出所有排行", async ({ page, request }) => {
    const res = await page.goto("/rankings/no-such-ranking");
    expect(res?.status()).toBe(404);
    const sitemap = await (await request.get("/sitemap.xml")).text();
    expect(sitemap).toContain("/rankings/high-dividend-yield</loc>");
    expect(sitemap).toContain("/rankings</loc>");
  });
});
