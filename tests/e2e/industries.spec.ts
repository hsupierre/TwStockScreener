import { expect, test } from "@playwright/test";

// 使用真實資料。
const stockLinks = (html: string) => [...html.matchAll(/href="\/stocks\/(\d{4})"/g)].map((m) => m[1]!);

test.describe("產業頁", () => {
  test("總覽 → 產業頁 → 個股頁，再從個股頁回到產業頁", async ({ page }) => {
    await page.goto("/industries");
    await expect(page.getByRole("heading", { level: 1, name: "台股產業總覽" })).toBeVisible();
    await page.getByRole("rowheader").getByRole("link", { name: "半導體業", exact: true }).click();
    await expect(page).toHaveURL(/\/industries\/semiconductor$/);
    await expect(page).toHaveTitle(/半導體業股票一覽/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      /\/industries\/semiconductor$/,
    );

    const table = page.getByRole("table", { name: "半導體業股票，依市值排序" });
    expect(await table.locator("tbody tr").count()).toBeGreaterThan(150);
    await table.getByRole("link", { name: /台積電/ }).click();
    await expect(page).toHaveURL(/\/stocks\/2330$/);
    await page.getByRole("link", { name: "看半導體業所有股票" }).click();
    await expect(page).toHaveURL(/\/industries\/semiconductor$/);
  });

  test("個股頁的同業比較：產業排名、標示目前股票、連到其他同業", async ({ page }) => {
    await page.goto("/stocks/2330");
    const peers = page.getByRole("region", { name: "同業比較" });
    await expect(peers.getByText("市值（高到低）").locator("..")).toContainText("第 1 名");
    await expect(peers.locator("tbody tr")).toHaveCount(7);
    const current = peers.locator('tr[aria-current="true"]');
    await expect(current).toContainText("台積電");
    await expect(current.getByRole("link")).toHaveCount(0);
    await expect(peers.locator("tbody").getByRole("link")).toHaveCount(6);
  });

  test("sitemap 的每個個股頁都能從產業頁連到；不存在的產業回傳 404", async ({ request, isMobile }) => {
    test.skip(isMobile, "與裝置無關，只測一次");
    const xml = await (await request.get("/sitemap.xml")).text();
    const paths = [...xml.matchAll(/<loc>[^<]*(\/industries\/[a-z-]+)<\/loc>/g)].map((m) => m[1]!);
    expect(paths.length).toBeGreaterThan(30);
    const pages = await Promise.all(paths.map(async (p) => (await request.get(p)).text()));
    const linked = new Set(pages.flatMap(stockLinks));
    const all = [...xml.matchAll(/\/stocks\/(\d{4})<\/loc>/g)].map((m) => m[1]!);
    expect(all.filter((code) => !linked.has(code))).toEqual([]);

    expect((await request.get("/industries/no-such-industry")).status()).toBe(404);
  });
});

test("首頁與選股器有標準網址，篩選條件不影響", async ({ page }) => {
  const canonical = page.locator('link[rel="canonical"]');
  await page.goto("/");
  await expect(canonical).toHaveAttribute("href", /^https?:\/\/[^/]+\/?$/);
  await page.goto("/screener?dy=4~&ind=半導體業");
  await expect(canonical).toHaveAttribute("href", /\/screener$/);
});
