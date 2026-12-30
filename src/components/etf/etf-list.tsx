"use client";

import { createParser, parseAsString, parseAsStringLiteral, useQueryStates } from "nuqs";
import { useMemo } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DEFAULT_ETF_SORT,
  ETF_CATEGORIES,
  ETF_SORT_KEYS,
  type EtfRow,
  type EtfSort,
  type EtfSortKey,
  filterEtfs,
  sortEtfs,
} from "@/lib/etf";

import { EtfTable } from "./etf-table";

const parseSort = createParser<EtfSort>({
  parse(value) {
    const [key, dir] = value.split(".");
    if (!(ETF_SORT_KEYS as readonly string[]).includes(key ?? "") || (dir !== "asc" && dir !== "desc"))
      return null;
    return { key: key as EtfSortKey, desc: dir === "desc" };
  },
  serialize: (s) => `${s.key}.${s.desc ? "desc" : "asc"}`,
  eq: (a, b) => a.key === b.key && a.desc === b.desc,
});

const PARSERS = {
  q: parseAsString.withDefault(""),
  type: parseAsStringLiteral(ETF_CATEGORIES.map((c) => c.id)),
  s: parseSort.withDefault(DEFAULT_ETF_SORT),
};

/** ETF 列表：搜尋、類型與排序都存在網址上，可以分享。 */
export function EtfList({ rows }: { rows: readonly EtfRow[] }) {
  const [{ q, type, s }, set] = useQueryStates(PARSERS, { history: "replace" });
  const results = useMemo(() => sortEtfs(filterEtfs(rows, q, type), s), [rows, q, type, s]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="search"
          value={q}
          onChange={(e) => void set({ q: e.target.value || null })}
          placeholder="代號或名稱，例如 0050、高股息"
          aria-label="搜尋 ETF 代號或名稱"
          className="sm:w-72"
        />
        <div role="group" aria-label="ETF 類型" className="flex flex-wrap gap-1">
          {[{ id: null, label: "全部" }, ...ETF_CATEGORIES].map((c) => (
            <Button
              key={c.label}
              size="sm"
              variant={type === c.id ? "default" : "outline"}
              aria-pressed={type === c.id}
              onClick={() => void set({ type: c.id })}
            >
              {c.label}
            </Button>
          ))}
        </div>
      </div>
      <p className="text-sm" aria-live="polite">
        共 <strong className="tabular text-base">{results.length}</strong> 檔
      </p>
      {results.length > 0 ? (
        <EtfTable rows={results} sort={s} onSort={(next) => void set({ s: next })} />
      ) : (
        <div className="rounded-md border px-4 py-16 text-center">
          <p className="font-medium">沒有符合條件的 ETF</p>
          <p className="mt-1 text-sm text-muted-foreground">
            只收錄以新台幣交易的 ETF，不含外幣計價的 K、C 類。
          </p>
        </div>
      )}
    </div>
  );
}

const noop = () => {};

/** 靜態外殼：讀取網址參數之前，先顯示預設排序的完整列表。 */
export function EtfListPreview({ rows }: { rows: readonly EtfRow[] }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="h-9 w-full rounded-md bg-muted sm:w-72" />
      <p className="text-sm">
        共 <strong className="tabular text-base">{rows.length}</strong> 檔
      </p>
      <EtfTable rows={sortEtfs(rows, DEFAULT_ETF_SORT)} sort={DEFAULT_ETF_SORT} onSort={noop} />
    </div>
  );
}
