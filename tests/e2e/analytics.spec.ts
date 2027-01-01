import { expect, type Page, test } from "@playwright/test";

/** 擋下 Vercel 的程式，事件會留在佇列裡，可以直接檢查送出前的過濾結果。 */
async function pageviewIsSent(page: Page) {
  const filter = () =>
    page.evaluate(() => {
      const queue = (window as unknown as { vaq?: [string, unknown][] }).vaq ?? [];
      const beforeSend = queue.find(([name]) => name === "beforeSend")?.[1] as
        ((e: object) => object | null) | undefined;
      return beforeSend ? beforeSend({ type: "pageview", url: location.href }) !== null : "尚未載入";
    });
  await expect.poll(filter).not.toBe("尚未載入");
  return filter();
}

test("隱私權頁可以關閉流量統計，換頁和重新整理後仍有效", async ({ page }) => {
  await page.route(/\/(script|insights)[^/]*\.js$|_vercel\/insights/, (route) => route.abort());
  await page.goto("/privacy");
  const checkbox = page.getByRole("checkbox", { name: "不要統計這個瀏覽器" });
  await expect(checkbox).not.toBeChecked();
  expect(await pageviewIsSent(page)).toBe(true);

  await checkbox.check();
  expect(await pageviewIsSent(page)).toBe(false);
  await page.goto("/");
  expect(await pageviewIsSent(page)).toBe(false);

  await page.goto("/privacy");
  await expect(checkbox).toBeChecked();
  await checkbox.uncheck();
  expect(await pageviewIsSent(page)).toBe(true);
});
