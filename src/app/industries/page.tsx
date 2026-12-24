import type { Metadata } from "next";
import Link from "next/link";

import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { DataFreshness } from "@/components/screener/data-freshness";
import { getSnapshot } from "@/lib/data/snapshot";
import { byMarketCap, industryHref, industryMedians, MEDIAN_METRICS } from "@/lib/industries";
import { formatMetric, trendClass } from "@/lib/screener/display";
import { METRIC_BY_KEY } from "@/lib/screener/metrics";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "台股產業總覽：各產業本益比、殖利率、ROE 比較",
  description:
    "台股上市櫃各產業的股票檔數，以及本益比、股價淨值比、殖利率、ROE、月營收年增率的中位數，點進產業可以看到所有股票，每個交易日自動更新。",
  alternates: { canonical: "/industries" },
};

const LEADERS = 3;

export default async function IndustriesPage() {
  const { rows, industries, freshness } = await getSnapshot();
  const groups = industries
    .map((name) => {
      const stocks = byMarketCap(rows.filter((r) => r.industry === name));
      return { name, href: industryHref(name), stocks, medians: industryMedians(stocks) };
    })
    .sort((a, b) => b.stocks.length - a.stocks.length);

  return (
    <div className="mx-auto flex max-w-screen-xl flex-col gap-6 px-4 py-6">
      <Breadcrumbs parents={[]} current="產業" />
      <header className="flex max-w-3xl flex-col gap-2">
        <h1 className="text-2xl font-bold sm:text-3xl">台股產業總覽</h1>
        <p className="text-muted-foreground">
          {`共 ${groups.length} 個產業、${rows.length.toLocaleString("zh-TW")} 檔上市櫃股票。各項指標是產業內所有股票的中位數，不受少數極端值影響。`}
        </p>
        <DataFreshness items={freshness} />
      </header>

      <div className="overflow-x-auto rounded-md border">
        <table className="tabular w-full min-w-max border-separate border-spacing-0 text-sm">
          <caption className="sr-only">台股各產業的股票檔數與指標中位數</caption>
          <thead className="bg-muted/60">
            <tr>
              <th scope="col" className="border-b px-3 py-2 text-left font-medium">
                產業
              </th>
              <th scope="col" className="border-b px-3 py-2 text-right font-medium">
                檔數
              </th>
              {MEDIAN_METRICS.map((key) => (
                <th key={key} scope="col" className="border-b px-3 py-2 text-right font-medium">
                  {METRIC_BY_KEY[key].label}
                </th>
              ))}
              <th scope="col" className="border-b px-3 py-2 text-left font-medium">
                市值前 {LEADERS} 大
              </th>
            </tr>
          </thead>
          <tbody>
            {groups.map(({ name, href, stocks, medians }) => (
              <tr key={name} className="hover:bg-muted/40">
                <th scope="row" className="border-b px-3 py-2 text-left font-medium whitespace-nowrap">
                  {href ? (
                    <Link href={href} className="hover:underline">
                      {name}
                    </Link>
                  ) : (
                    name
                  )}
                </th>
                <td className="border-b px-3 py-2 text-right">{stocks.length}</td>
                {MEDIAN_METRICS.map((key) => (
                  <td
                    key={key}
                    className={cn(
                      "border-b px-3 py-2 text-right whitespace-nowrap",
                      trendClass(METRIC_BY_KEY[key], medians[key]),
                    )}
                  >
                    {formatMetric(METRIC_BY_KEY[key], medians[key])}
                  </td>
                ))}
                <td className="border-b px-3 py-2 whitespace-nowrap text-muted-foreground">
                  {stocks
                    .slice(0, LEADERS)
                    .map((s) => s.name)
                    .join("、")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
