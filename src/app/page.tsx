import { ArrowRight, ExternalLink, Grid3x3, type LucideIcon } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";

import { BetaDialog, type BetaLinks } from "@/components/home/beta-dialog";
import { MarketIndices } from "@/components/home/market-indices";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { getMarketIndices } from "@/lib/data/market-index";
import { getSnapshot } from "@/lib/data/snapshot";
import { industryHref } from "@/lib/industries";
import { RANKINGS } from "@/lib/rankings";
import { PRESETS } from "@/lib/screener/presets";
import { presetHref } from "@/lib/screener/search-params";

interface Work {
  name: string;
  description: string;
  /** 站外介紹頁（另開新視窗） */
  url: string;
  icon: LucideIcon;
  /** Google Play 封閉測試中的 App：顯示「加入封測」 */
  beta?: BetaLinks;
}

/** 首頁底部「其他作品」。 */
const OTHER_WORKS: Work[] = [
  {
    name: "棋類對弈",
    description:
      "中國象棋、暗棋、圍棋、五子棋、西洋棋、將棋、黑白棋與跳棋共 8 種棋類，五段 AI 難度與殘局闖關（Android App，封閉測試中）。",
    url: "https://sites.google.com/view/hsugame/xiangqi",
    icon: Grid3x3,
    beta: {
      groupUrl: "https://groups.google.com/g/appstest2026",
      testingUrl: "https://play.google.com/apps/testing/com.hsupierre.xiangqi",
    },
  },
];

export const metadata: Metadata = { alternates: { canonical: "/" } };

export default async function HomePage() {
  const [{ industries }, indices] = await Promise.all([getSnapshot(), getMarketIndices()]);
  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:py-20">
      <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <section className="max-w-2xl">
          <h1 className="text-3xl font-bold tracking-tight sm:text-5xl">用基本面找出值得研究的台股</h1>
          <p className="mt-4 text-lg text-muted-foreground">
            涵蓋上市、上櫃約 1,900 檔股票，可依本益比、殖利率、ROE、營收成長、負債比等條件自由組合；
            每日收盤後更新估值，月營收與季報公告後同步更新。
          </p>
          <Button asChild size="lg" className="mt-8">
            <Link href="/screener">
              開始選股
              <ArrowRight aria-hidden />
            </Link>
          </Button>
        </section>
        <MarketIndices indices={indices} />
      </div>

      <section aria-labelledby="presets-heading" className="mt-16">
        <h2 id="presets-heading" className="text-xl font-semibold">
          從策略模板開始
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          套用後可以再調整任何條件；篩選條件會保存在網址中，方便分享。
        </p>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {PRESETS.map((p) => (
            <Link key={p.id} href={presetHref(p) as Route} className="group">
              <Card className="h-full transition-colors group-hover:border-foreground/30">
                <CardHeader>
                  <CardTitle className="flex items-center justify-between">
                    {p.name}
                    <ArrowRight
                      className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                      aria-hidden
                    />
                  </CardTitle>
                  <CardDescription>{p.description}</CardDescription>
                </CardHeader>
              </Card>
            </Link>
          ))}
        </div>
      </section>

      <section aria-labelledby="rankings-heading" className="mt-16">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="rankings-heading" className="text-xl font-semibold">
            熱門排行
          </h2>
          <Link href="/rankings" className="text-sm text-muted-foreground hover:text-foreground">
            全部排行榜
          </Link>
        </div>
        <ul className="mt-4 flex flex-wrap gap-2">
          {RANKINGS.map((r) => (
            <li key={r.slug}>
              <Button asChild variant="secondary" size="sm">
                <Link href={`/rankings/${r.slug}` as Route}>{r.name}</Link>
              </Button>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="industries-heading" className="mt-16">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="industries-heading" className="text-xl font-semibold">
            依產業瀏覽
          </h2>
          <Link href="/industries" className="text-sm text-muted-foreground hover:text-foreground">
            產業總覽
          </Link>
        </div>
        <ul className="mt-4 flex flex-wrap gap-2">
          {industries.map((name) => {
            const href = industryHref(name);
            return href ? (
              <li key={name}>
                <Button asChild variant="secondary" size="sm">
                  <Link href={href}>{name}</Link>
                </Button>
              </li>
            ) : null;
          })}
        </ul>
      </section>

      <section aria-labelledby="works-heading" className="mt-16">
        <h2 id="works-heading" className="text-xl font-semibold">
          其他作品
        </h2>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {OTHER_WORKS.map((w) => (
            <Card key={w.url} className="h-full">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <w.icon className="size-5 text-muted-foreground" aria-hidden />
                  {w.name}
                </CardTitle>
                <CardDescription>{w.description}</CardDescription>
              </CardHeader>
              <CardFooter className="mt-auto flex-wrap gap-2">
                <Button asChild variant="outline" size="sm">
                  <a href={w.url} target="_blank" rel="noopener noreferrer">
                    遊戲介紹
                    <ExternalLink aria-hidden />
                    <span className="sr-only">（另開新視窗）</span>
                  </a>
                </Button>
                {w.beta && <BetaDialog app={w.name} links={w.beta} />}
              </CardFooter>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}
