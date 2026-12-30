import type { Metadata } from "next";
import { Suspense } from "react";

import { EtfList, EtfListPreview } from "@/components/etf/etf-list";
import { getEtfs } from "@/lib/data/etf";

export const metadata: Metadata = {
  title: "台股 ETF 列表：殖利率、配息、成交量",
  description:
    "台股上市櫃 ETF 一覽：收盤價、漲跌幅、近一年殖利率與配息次數、成交量，可依類型篩選與排序，每個交易日自動更新。",
  alternates: { canonical: "/etfs" },
};

export default async function EtfsPage() {
  const rows = await getEtfs();
  const date = rows.reduce((max, r) => (r.tradeDate > max ? r.tradeDate : max), "");
  return (
    <div className="mx-auto flex max-w-screen-xl flex-col gap-6 px-4 py-8">
      <header className="flex max-w-3xl flex-col gap-2">
        <h1 className="text-2xl font-bold sm:text-3xl">台股 ETF</h1>
        <p className="text-muted-foreground">
          近一年殖利率是「近一年每股配息 ÷ 收盤價」。配息可能來自收益平準金或資本利得，殖利率高不代表報酬高。
        </p>
        <p className="tabular text-xs text-muted-foreground">{date} 收盤</p>
      </header>
      <Suspense fallback={<EtfListPreview rows={rows} />}>
        <EtfList rows={rows} />
      </Suspense>
    </div>
  );
}
