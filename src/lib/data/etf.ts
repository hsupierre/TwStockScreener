import "server-only";

import { cacheLife, cacheTag } from "next/cache";

import { type Distribution, ETF_CODE_RE, type EtfRow, type EtfSplit } from "@/lib/etf";
import { createSupabasePublicClient } from "@/lib/supabase/public";
import type { Database } from "@/types/database";

import { SNAPSHOT_TAG } from "./snapshot";

/** 超過這個天數沒有成交的，視為已下市或清算 */
const STALE_DAYS = 30;

function toRow(r: Database["public"]["Views"]["etf_overview"]["Row"]): EtfRow {
  const close = r.close!;
  return {
    code: r.code!,
    name: r.name!,
    market: r.market!,
    close,
    change: r.change,
    changePct: r.change === null || close === r.change ? null : (r.change / (close - r.change)) * 100,
    tradeDate: r.trade_date!,
    volume: r.volume,
    tradeValue: r.trade_value,
    cash12m: r.cash_12m ?? 0,
    payments12m: r.payments_12m ?? 0,
    dividendYield: r.dividend_yield ?? 0,
  };
}

/** 所有 ETF（約 370 檔），與快照在同一次 daily 更新，所以共用 SNAPSHOT_TAG。 */
export async function getEtfs(): Promise<EtfRow[]> {
  "use cache";
  cacheTag(SNAPSHOT_TAG);
  cacheLife("hours");

  const { data, error } = await createSupabasePublicClient().from("etf_overview").select("*").order("code");
  if (error) throw new Error(`讀取 ETF 失敗：${error.message}`);
  const latest = Math.max(...data.map((r) => Date.parse(r.trade_date!)));
  return data.filter((r) => latest - Date.parse(r.trade_date!) <= STALE_DAYS * 86_400_000).map(toRow);
}

export interface EtfDetail {
  etf: EtfRow;
  /** 由新到舊 */
  distributions: Distribution[];
  splits: EtfSplit[];
}

/** 不存在時回傳 null。 */
export async function getEtfDetail(code: string): Promise<EtfDetail | null> {
  "use cache";
  cacheTag(SNAPSHOT_TAG);
  cacheLife("hours");

  if (!ETF_CODE_RE.test(code)) return null;
  const db = createSupabasePublicClient();
  const [etf, ex, splits] = await Promise.all([
    db.from("etf_overview").select("*").eq("code", code).maybeSingle(),
    db
      .from("ex_rights")
      .select("trade_date, cash_dividend, prev_close")
      .eq("code", code)
      .gt("cash_dividend", 0)
      .order("trade_date", { ascending: false }),
    db
      .from("etf_splits")
      .select("trade_date, ratio")
      .eq("code", code)
      .order("trade_date", { ascending: false }),
  ]);
  const error = etf.error ?? ex.error ?? splits.error;
  if (error) throw new Error(`讀取 ETF ${code} 失敗：${error.message}`);
  if (!etf.data) return null;
  return {
    etf: toRow(etf.data),
    distributions: ex.data!.map((r) => ({
      date: r.trade_date,
      cash: r.cash_dividend!,
      prevClose: r.prev_close,
    })),
    splits: splits.data!.map((s) => ({ date: s.trade_date, ratio: s.ratio })),
  };
}
