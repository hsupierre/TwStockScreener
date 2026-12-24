import { ChevronRight, SlidersHorizontal } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { DataFreshness } from "@/components/screener/data-freshness";
import { StockTable } from "@/components/stock-table";
import { Button } from "@/components/ui/button";
import { getSnapshot } from "@/lib/data/snapshot";
import { getSiteUrl } from "@/lib/env";
import { buildRanking, RANKING_BY_SLUG, RANKING_SIZE, RANKINGS, rankingScreenerHref } from "@/lib/rankings";
import { formatMetric } from "@/lib/screener/display";
import { METRIC_BY_KEY } from "@/lib/screener/metrics";
import { siteConfig } from "@/lib/site";

/** 與個股頁相同：整頁靜態輸出，沒有定義的排行回傳真正的 404。 */
export const ensureStatic = "navigation";

export function generateStaticParams() {
  return RANKINGS.map((r) => ({ slug: r.slug }));
}

async function load(slug: string) {
  const def = RANKING_BY_SLUG[slug];
  if (!def) return null;
  const { rows, freshness } = await getSnapshot();
  const asOf = freshness.find((f) => f.job === "snapshot")?.asOf ?? null;
  return { def, rows: buildRanking(rows, def), freshness, asOf };
}

export async function generateMetadata({ params }: PageProps<"/rankings/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const data = await load(slug);
  if (!data) return { title: "找不到這個排行" };
  const { def, rows, asOf } = data;
  const metric = METRIC_BY_KEY[def.metric];
  const top = rows
    .slice(0, 3)
    .map((r, i) => `第 ${i + 1} 名 ${r.name}（${formatMetric(metric, r[def.metric])}）`)
    .join("、");
  const title = `${def.title}（前 ${RANKING_SIZE} 名）`;
  const description = `${def.description}${top ? `${top}。` : ""}${asOf ? `資料日期 ${asOf}，` : ""}每個交易日自動更新。`;
  return {
    title,
    description,
    alternates: { canonical: `/rankings/${slug}` },
    openGraph: { title: `${title}｜${siteConfig.name}`, description, url: `/rankings/${slug}` },
  };
}

export default async function RankingPage({ params }: PageProps<"/rankings/[slug]">) {
  const { slug } = await params;
  const data = await load(slug);
  if (!data) notFound();
  const { def, rows, freshness } = data;
  const site = getSiteUrl();
  const url = (path: string) => new URL(path, site).toString();

  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: siteConfig.name, item: url("/") },
        { "@type": "ListItem", position: 2, name: "排行榜", item: url("/rankings") },
        { "@type": "ListItem", position: 3, name: def.title },
      ],
    },
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: def.title,
      itemListOrder: def.desc
        ? "https://schema.org/ItemListOrderDescending"
        : "https://schema.org/ItemListOrderAscending",
      numberOfItems: rows.length,
      itemListElement: rows.map((r, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: `${r.name}（${r.code}）`,
        url: url(`/stocks/${r.code}`),
      })),
    },
  ];

  return (
    <div className="mx-auto flex max-w-screen-xl flex-col gap-6 px-4 py-6">
      <script
        type="application/ld+json"
        // 內容皆為伺服器端產生的固定結構，跳脫 < 避免結束 script 標籤
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />

      <nav aria-label="麵包屑" className="flex items-center gap-1 text-sm text-muted-foreground">
        <Link href="/" className="hover:text-foreground">
          首頁
        </Link>
        <ChevronRight className="size-3.5" aria-hidden />
        <Link href="/rankings" className="hover:text-foreground">
          排行榜
        </Link>
        <ChevronRight className="size-3.5" aria-hidden />
        <span className="text-foreground">{def.name}</span>
      </nav>

      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-3xl flex-col gap-2">
          <h1 className="text-2xl font-bold sm:text-3xl">{def.title}</h1>
          <p className="text-muted-foreground">
            {def.description}列出前 {RANKING_SIZE} 名，每個交易日收盤後自動更新。
          </p>
          <DataFreshness items={freshness} />
        </div>
        <Button asChild variant="outline">
          <Link href={rankingScreenerHref(def) as Route}>
            <SlidersHorizontal aria-hidden />
            在選股器中調整條件
          </Link>
        </Button>
      </header>

      {rows.length > 0 ? (
        <StockTable
          caption={`${def.title}，前 ${rows.length} 名`}
          columns={[def.metric, ...def.columns]}
          rows={rows}
          showIndustry
        />
      ) : (
        <p className="rounded-md border px-4 py-12 text-center text-muted-foreground">
          目前沒有符合條件的股票。
        </p>
      )}

      <p className="text-xs text-muted-foreground">
        排行只依公開資料計算，門檻是為了排除流動性太低或基期太小的極端值，不代表推薦，也不構成投資建議。
      </p>

      <section aria-labelledby="more-rankings" className="flex flex-col gap-3">
        <h2 id="more-rankings" className="text-lg font-semibold">
          其他排行
        </h2>
        <ul className="flex flex-wrap gap-2">
          {RANKINGS.filter((r) => r.slug !== def.slug).map((r) => (
            <li key={r.slug}>
              <Button asChild variant="secondary" size="sm">
                <Link href={`/rankings/${r.slug}` as Route}>{r.name}</Link>
              </Button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
