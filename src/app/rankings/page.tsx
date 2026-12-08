import { ArrowRight } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";

import { DataFreshness } from "@/components/screener/data-freshness";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getSnapshot } from "@/lib/data/snapshot";
import { buildRanking, RANKING_GROUPS, RANKING_SIZE, RANKINGS } from "@/lib/rankings";
import { formatMetric } from "@/lib/screener/display";
import { METRIC_BY_KEY } from "@/lib/screener/metrics";

export const metadata: Metadata = {
  title: "台股排行榜：高殖利率、低本益比、營收成長、ROE、漲跌幅",
  description:
    "台股上市櫃股票排行：高殖利率、連續配息、低本益比、低股價淨值比、月營收年增、EPS 成長、ROE、市值、今日漲跌幅與成交量，每個交易日自動更新。",
  alternates: { canonical: "/rankings" },
};

const PREVIEW = 3;

export default async function RankingsPage() {
  const { rows, freshness } = await getSnapshot();
  return (
    <div className="mx-auto flex max-w-screen-xl flex-col gap-8 px-4 py-8">
      <header className="flex max-w-3xl flex-col gap-2">
        <h1 className="text-2xl font-bold sm:text-3xl">台股排行榜</h1>
        <p className="text-muted-foreground">
          依股利、估值、成長、獲利與今日行情排出前 {RANKING_SIZE} 名，每個交易日收盤後自動更新；
          每個排行都可以在選股器中再加上自己的條件。
        </p>
        <DataFreshness items={freshness} />
      </header>

      {RANKING_GROUPS.map((group) => (
        <section key={group.id} aria-labelledby={`group-${group.id}`} className="flex flex-col gap-4">
          <h2 id={`group-${group.id}`} className="text-lg font-semibold">
            {group.label}
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {RANKINGS.filter((r) => r.group === group.id).map((def) => {
              const metric = METRIC_BY_KEY[def.metric];
              const top = buildRanking(rows, def, PREVIEW);
              return (
                <Link key={def.slug} href={`/rankings/${def.slug}` as Route} className="group">
                  <Card className="h-full transition-colors group-hover:border-foreground/30">
                    <CardHeader>
                      <CardTitle className="flex items-center justify-between">
                        {def.title.replace(/^台股/, "")}
                        <ArrowRight
                          className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                          aria-hidden
                        />
                      </CardTitle>
                      <CardDescription>{def.description}</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <ol className="tabular flex flex-col gap-1 text-sm">
                        {top.map((r, i) => (
                          <li key={r.code} className="flex justify-between gap-2">
                            <span className="truncate">
                              <span className="mr-2 text-muted-foreground">{i + 1}</span>
                              {r.name}
                              <span className="ml-1 font-mono text-xs text-muted-foreground">{r.code}</span>
                            </span>
                            <span className="font-medium">{formatMetric(metric, r[def.metric])}</span>
                          </li>
                        ))}
                      </ol>
                    </CardContent>
                  </Card>
                </Link>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
