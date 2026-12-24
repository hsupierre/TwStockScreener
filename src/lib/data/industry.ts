import "server-only";

import { cacheLife, cacheTag } from "next/cache";

import type { IndustryStock } from "@/lib/industries";
import { createSupabasePublicClient } from "@/lib/supabase/public";

import { SNAPSHOT_TAG } from "./snapshot";

/**
 * 同產業的股票（最多約 210 檔）。個股頁有約 2,000 頁，各自產生時若都讀整份快照會很耗流量，
 * 所以只查這個產業、只取用得到的欄位（與 INDUSTRY_COLUMNS 相同）。
 */
export async function getIndustryStocks(industry: string): Promise<IndustryStock[]> {
  "use cache";
  cacheTag(SNAPSHOT_TAG);
  cacheLife("hours");

  const { data, error } = await createSupabasePublicClient()
    .from("screen_snapshot")
    .select("code, name, market, market_cap, close, change_pct, pe, pb, dividend_yield, roe_ttm, revenue_yoy")
    .eq("industry", industry)
    .order("code");
  if (error) throw new Error(`讀取${industry}股票失敗：${error.message}`);
  return data;
}
