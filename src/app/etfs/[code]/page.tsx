import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { DistributionTables } from "@/components/etf/distribution-tables";
import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { WatchButton } from "@/components/member/watch-button";
import { TradeButton } from "@/components/portfolio/trade-button";
import { DailyChart } from "@/components/stock/daily-chart";
import { PriceSummary } from "@/components/stock/price-summary";
import { Badge } from "@/components/ui/badge";
import { type EtfDetail, getEtfDetail, getEtfs } from "@/lib/data/etf";
import { DEFAULT_ETF_SORT, distributionYears, etfCategoryLabel, sortEtfs, splitLabel } from "@/lib/etf";
import { EMPTY, formatNumber, formatPercent } from "@/lib/format";
import { MARKET_LABELS, type Market } from "@/lib/screener/types";
import { siteConfig } from "@/lib/site";

/** 與個股頁相同：整頁靜態，不存在的代號才能回傳真正的 404。 */
export const ensureStatic = "navigation";

const PRERENDER_COUNT = 30;

export async function generateStaticParams() {
  return sortEtfs(await getEtfs(), DEFAULT_ETF_SORT)
    .slice(0, PRERENDER_COUNT)
    .map((r) => ({ code: r.code }));
}

function describe({ etf }: EtfDetail): string {
  const parts = [
    `收盤價 ${formatNumber(etf.close)} 元`,
    etf.cash12m > 0 &&
      `近一年配息 ${etf.payments12m} 次共 ${formatNumber(etf.cash12m, 3)} 元、殖利率 ${formatPercent(etf.dividendYield)}`,
  ].filter(Boolean);
  return `${etf.name}（${etf.code}）${parts.join("，")}。歷年配息紀錄、除息日與日 K 線圖。`;
}

export async function generateMetadata({ params }: PageProps<"/etfs/[code]">): Promise<Metadata> {
  const { code } = await params;
  const detail = await getEtfDetail(code);
  if (!detail) return { title: "找不到這檔 ETF" };
  const title = `${detail.etf.name}（${code}）配息、殖利率、除息日`;
  const description = describe(detail);
  return {
    title,
    description,
    alternates: { canonical: `/etfs/${code}` },
    openGraph: { type: "article", title: `${title}｜${siteConfig.name}`, description, url: `/etfs/${code}` },
  };
}

function Section({
  id,
  title,
  note,
  children,
}: {
  id: string;
  title: string;
  note: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={id} className="text-lg font-semibold">
          {title}
        </h2>
        <p className="text-xs text-muted-foreground">{note}</p>
      </div>
      {children}
    </section>
  );
}

export default async function EtfPage({ params }: PageProps<"/etfs/[code]">) {
  const { code } = await params;
  const detail = await getEtfDetail(code);
  if (!detail) notFound();
  const { etf, distributions, splits } = detail;

  return (
    <article className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-6">
      <Breadcrumbs parents={[{ name: "ETF", href: "/etfs" }]} current={etf.name} />

      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-bold">
            {etf.name}
            <span className="ml-3 font-mono text-xl font-normal text-muted-foreground">{code}</span>
          </h1>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">{MARKET_LABELS[etf.market as Market] ?? etf.market}</Badge>
            <Badge variant="outline">ETF・{etfCategoryLabel(code)}</Badge>
          </div>
        </div>
        <div className="flex items-end gap-4">
          <PriceSummary
            snapshot={{
              close: etf.close,
              change: etf.change,
              change_pct: etf.changePct,
              volume: etf.volume,
              trade_value: etf.tradeValue,
              price_date: etf.tradeDate,
            }}
          />
          <div className="flex flex-col items-end gap-2">
            <WatchButton code={code} name={etf.name} />
            <TradeButton code={code} name={etf.name} />
          </div>
        </div>
      </header>

      <Section
        id="daily"
        title="日線圖"
        note={`會員限定；紅漲綠跌，成交量不含零股與鉅額交易${splits.length > 0 ? "；分割前的價格已還原" : ""}`}
      >
        <DailyChart code={code} />
      </Section>

      <Section id="distributions" title="配息" note="配息可能來自收益平準金或資本利得，殖利率高不代表報酬高">
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {[
            ["近一年殖利率", etf.cash12m ? formatPercent(etf.dividendYield) : EMPTY],
            ["近一年配息", etf.cash12m ? `${formatNumber(etf.cash12m, 3)} 元` : EMPTY],
            ["近一年配息次數", etf.payments12m ? `${etf.payments12m} 次` : EMPTY],
          ].map(([k, v]) => (
            <div key={k} className="rounded-lg border p-4">
              <dt className="text-sm text-muted-foreground">{k}</dt>
              <dd className="tabular mt-1 text-xl font-semibold">{v}</dd>
            </div>
          ))}
        </dl>
        <DistributionTables years={distributionYears(distributions, splits)} recent={distributions} />
        {splits.length > 0 && (
          <p className="text-sm text-muted-foreground">
            分割紀錄：{splits.map((s) => `${s.date}（${splitLabel(s.ratio)}）`).join("、")}
            。年度合計已把分割前的配息換算成目前的每股金額；單次金額是當時實際配發的數字。
          </p>
        )}
      </Section>
    </article>
  );
}
