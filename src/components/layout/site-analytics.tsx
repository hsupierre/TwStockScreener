"use client";

import { Analytics } from "@vercel/analytics/next";
import { useSyncExternalStore } from "react";

import { filterAnalytics, isAnalyticsOff, saveAnalyticsOff, subscribeAnalytics } from "@/lib/analytics";

/** 匿名流量統計（不使用 cookie）；只在 Vercel 上送出資料，本機開發時只會印在 console。 */
export function SiteAnalytics() {
  return <Analytics beforeSend={filterAnalytics} />;
}

/** 隱私權頁的開關。 */
export function AnalyticsOptOut() {
  const off = useSyncExternalStore(subscribeAnalytics, isAnalyticsOff, () => false);
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-lg border p-4">
      <input
        type="checkbox"
        checked={off}
        onChange={(e) => saveAnalyticsOff(e.target.checked)}
        className="mt-1.5 size-4 shrink-0 accent-primary"
      />
      <span>
        <span className="font-medium">不要統計這個瀏覽器</span>
        <span className="block text-muted-foreground">
          立即生效，設定只存在這個瀏覽器；其他裝置或瀏覽器要分別設定，清除網站資料後要重新勾選。
        </span>
      </span>
    </label>
  );
}
