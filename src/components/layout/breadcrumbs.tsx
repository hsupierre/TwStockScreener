import { ChevronRight } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { Fragment } from "react";

import { getSiteUrl } from "@/lib/env";
import { siteConfig } from "@/lib/site";

export interface Crumb {
  name: string;
  href: Route;
}

/** 麵包屑導覽與對應的 BreadcrumbList 結構化資料；parents 不含首頁。 */
export function Breadcrumbs({ parents, current }: { parents: readonly Crumb[]; current: string }) {
  const site = getSiteUrl();
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      ...[{ name: siteConfig.name, href: "/" }, ...parents].map((c, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: c.name,
        item: new URL(c.href, site).toString(),
      })),
      { "@type": "ListItem", position: parents.length + 2, name: current },
    ],
  };
  return (
    <>
      <script
        type="application/ld+json"
        // 內容皆為伺服器端產生的固定結構，跳脫 < 避免結束 script 標籤
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
      <nav aria-label="麵包屑" className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
        {[{ name: "首頁", href: "/" as Route }, ...parents].map((c) => (
          <Fragment key={c.href}>
            <Link href={c.href} className="hover:text-foreground">
              {c.name}
            </Link>
            <ChevronRight className="size-3.5" aria-hidden />
          </Fragment>
        ))}
        <span className="text-foreground">{current}</span>
      </nav>
    </>
  );
}
