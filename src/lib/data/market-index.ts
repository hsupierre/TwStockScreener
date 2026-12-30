import "server-only";

import { cacheLife, cacheTag } from "next/cache";

import {
  INDEX_HISTORY_DAYS,
  INDEX_NAMES,
  type IndexMarket,
  type MarketIndex,
  toMarketIndex,
} from "@/lib/market-index";
import { createSupabasePublicClient } from "@/lib/supabase/public";

import { SNAPSHOT_TAG } from "./snapshot";

/** 大盤指數與快照在同一次 daily 更新，所以共用 SNAPSHOT_TAG。 */
export async function getMarketIndices(): Promise<MarketIndex[]> {
  "use cache";
  cacheTag(SNAPSHOT_TAG);
  cacheLife("hours");

  const db = createSupabasePublicClient();
  const indices = await Promise.all(
    (Object.keys(INDEX_NAMES) as IndexMarket[]).map(async (market) => {
      const { data, error } = await db
        .from("market_indices")
        .select("market, trade_date, close, change, turnover")
        .eq("market", market)
        .order("trade_date", { ascending: false })
        .limit(INDEX_HISTORY_DAYS);
      if (error) throw new Error(`讀取${INDEX_NAMES[market]}失敗：${error.message}`);
      return toMarketIndex(market, data);
    }),
  );
  return indices.filter((i) => i !== null);
}
