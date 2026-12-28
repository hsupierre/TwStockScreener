import type { Metadata } from "next";

import { PortfolioView } from "@/components/portfolio/portfolio-view";

export const metadata: Metadata = {
  title: "我的持倉",
  robots: { index: false },
};

/** 靜態頁面；交易紀錄與收盤價都在瀏覽器端以會員身分讀取。 */
export default function PortfolioPage() {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-6">
      <h1 className="text-2xl font-bold">我的持倉</h1>
      <PortfolioView />
    </div>
  );
}
