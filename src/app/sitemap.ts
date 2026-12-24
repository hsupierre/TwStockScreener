import type { MetadataRoute } from "next";

import { getSnapshot } from "@/lib/data/snapshot";
import { getSiteUrl } from "@/lib/env";
import { industryHref } from "@/lib/industries";
import { RANKINGS } from "@/lib/rankings";

/** 首頁、選股器、排行榜、產業頁與所有上市櫃個股頁（約 2,000 個網址，遠低於單一 sitemap 5 萬筆的上限）。 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const site = getSiteUrl();
  const { rows, industries, freshness } = await getSnapshot();
  const updated = freshness.find((f) => f.job === "snapshot")?.finishedAt;
  const lastModified = updated ? new Date(updated) : undefined;
  const url = (path: string) => new URL(path, site).toString();
  return [
    { url: url("/"), changeFrequency: "weekly", priority: 1 },
    { url: url("/screener"), lastModified, changeFrequency: "daily", priority: 0.9 },
    { url: url("/rankings"), lastModified, changeFrequency: "daily", priority: 0.8 },
    ...RANKINGS.map((r) => ({
      url: url(`/rankings/${r.slug}`),
      lastModified,
      changeFrequency: "daily" as const,
      priority: 0.8,
    })),
    ...["/industries", ...industries.flatMap((name) => industryHref(name) ?? [])].map((path) => ({
      url: url(path),
      lastModified,
      changeFrequency: "daily" as const,
      priority: 0.8,
    })),
    ...rows.map((r) => ({
      url: url(`/stocks/${r.code}`),
      lastModified,
      changeFrequency: "daily" as const,
      priority: 0.6,
    })),
  ];
}
