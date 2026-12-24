import { SlidersHorizontal } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { DataFreshness } from "@/components/screener/data-freshness";
import { StockTable } from "@/components/stock-table";
import { Button } from "@/components/ui/button";
import { getSnapshot } from "@/lib/data/snapshot";
import {
  byMarketCap,
  INDUSTRY_COLUMNS,
  industryHref,
  industryMedians,
  industryName,
  MEDIAN_METRICS,
} from "@/lib/industries";
import { formatMetric, trendClass } from "@/lib/screener/display";
import { METRIC_BY_KEY } from "@/lib/screener/metrics";
import { screenerHref } from "@/lib/screener/search-params";
import { siteConfig } from "@/lib/site";
import { cn } from "@/lib/utils";

/** 與個股頁相同：整頁靜態輸出，不存在或沒有股票的產業回傳真正的 404。 */
export const ensureStatic = "navigation";

export async function generateStaticParams() {
  const { industries } = await getSnapshot();
  return industries.flatMap((name) => {
    const slug = industryHref(name)?.split("/").pop();
    return slug ? [{ slug }] : [];
  });
}

async function load(slug: string) {
  const name = industryName(slug);
  if (!name) return null;
  const { rows, industries, freshness } = await getSnapshot();
  const stocks = byMarketCap(rows.filter((r) => r.industry === name));
  if (stocks.length === 0) return null;
  const listed = stocks.filter((s) => s.market === "twse").length;
  return {
    name,
    stocks,
    industries,
    freshness,
    medians: industryMedians(stocks),
    counts: `共 ${stocks.length} 檔（上市 ${listed}、上櫃 ${stocks.length - listed}）`,
  };
}

export async function generateMetadata({ params }: PageProps<"/industries/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const data = await load(slug);
  if (!data) return { title: "找不到這個產業" };
  const { name, stocks, medians, counts } = data;
  const parts = (["pe", "dividend_yield", "roe_ttm"] as const)
    .filter((k) => medians[k] !== null)
    .map((k) => {
      const m = METRIC_BY_KEY[k];
      return `${m.label} ${formatMetric(m, medians[k])}${k === "pe" ? " 倍" : ""}`;
    });
  const leaders = stocks
    .slice(0, 3)
    .map((s) => s.name)
    .join("、");
  const title = `${name}股票一覽：本益比、殖利率、ROE 比較`;
  const description =
    `台股${name}${counts}，市值較大的有${leaders}。` +
    (parts.length ? `產業中位數：${parts.join("、")}。` : "") +
    "完整名單依市值排序，每個交易日自動更新。";
  return {
    title,
    description,
    alternates: { canonical: `/industries/${slug}` },
    openGraph: { title: `${title}｜${siteConfig.name}`, description, url: `/industries/${slug}` },
  };
}

export default async function IndustryPage({ params }: PageProps<"/industries/[slug]">) {
  const { slug } = await params;
  const data = await load(slug);
  if (!data) notFound();
  const { name, stocks, industries, freshness, medians, counts } = data;

  return (
    <div className="mx-auto flex max-w-screen-xl flex-col gap-6 px-4 py-6">
      <Breadcrumbs parents={[{ name: "產業", href: "/industries" }]} current={name} />

      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-3xl flex-col gap-2">
          <h1 className="text-2xl font-bold sm:text-3xl">{name}股票一覽</h1>
          <p className="text-muted-foreground">{`${counts}，依市值由大到小排列，每個交易日收盤後自動更新。`}</p>
          <DataFreshness items={freshness} />
        </div>
        <Button asChild variant="outline">
          <Link href={screenerHref({ ind: [name] }) as Route}>
            <SlidersHorizontal aria-hidden />
            在選股器中篩選
          </Link>
        </Button>
      </header>

      <section aria-labelledby="medians" className="flex flex-col gap-3">
        <h2 id="medians" className="text-lg font-semibold">
          產業中位數
        </h2>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {MEDIAN_METRICS.map((key) => (
            <div key={key} className="rounded-lg border p-4" title={METRIC_BY_KEY[key].description}>
              <dt className="text-xs text-muted-foreground">{METRIC_BY_KEY[key].label}</dt>
              <dd
                className={cn("tabular text-xl font-semibold", trendClass(METRIC_BY_KEY[key], medians[key]))}
              >
                {formatMetric(METRIC_BY_KEY[key], medians[key])}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="stocks" className="flex flex-col gap-3">
        <h2 id="stocks" className="text-lg font-semibold">
          {name}所有股票
        </h2>
        <StockTable caption={`${name}股票，依市值排序`} columns={INDUSTRY_COLUMNS} rows={stocks} />
      </section>

      <p className="text-xs text-muted-foreground">
        產業分類依證交所與櫃買中心公布的產業別。資料僅供參考，不構成投資建議。
      </p>

      <section aria-labelledby="more-industries" className="flex flex-col gap-3">
        <h2 id="more-industries" className="text-lg font-semibold">
          其他產業
        </h2>
        <ul className="flex flex-wrap gap-2">
          {industries.map((other) => {
            const href = industryHref(other);
            return href && other !== name ? (
              <li key={other}>
                <Button asChild variant="secondary" size="sm">
                  <Link href={href}>{other}</Link>
                </Button>
              </li>
            ) : null;
          })}
        </ul>
      </section>
    </div>
  );
}
