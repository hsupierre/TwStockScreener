"use client";

import type { BenchmarkPoint, CloseSeries } from "@/lib/portfolio/history";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

import { chunkCodes } from "./portfolio";

export interface HistorySource {
  series: readonly CloseSeries[];
  benchmark: readonly BenchmarkPoint[];
}

/** 走勢圖需要的歷史收盤價與大盤報酬指數（從第一筆交易開始；資料庫有多久就讀多久）。 */
export async function fetchHistorySource(codes: readonly string[], since: string): Promise<HistorySource> {
  const db = createSupabaseBrowserClient();
  const [index, ...closes] = await Promise.all([
    db
      .from("market_indices")
      .select("trade_date, return_close")
      .eq("market", "twse")
      .gte("trade_date", since)
      .order("trade_date", { ascending: false })
      .limit(1000), // 約 4 年，比每日行情保留的 3 年長
    ...chunkCodes(codes).map((chunk) => db.rpc("portfolio_closes", { codes: chunk, since })),
  ]);
  const error = index.error ?? closes.find((c) => c.error)?.error;
  if (error) throw error;
  return {
    series: closes.flatMap((c) => c.data ?? []),
    benchmark: index.data!.map((r) => ({ date: r.trade_date, close: r.return_close })).reverse(),
  };
}
