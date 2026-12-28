"use client";

import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Command, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { searchSecurities } from "@/lib/member/portfolio";
import type { Security } from "@/lib/portfolio/types";

type Result = { query: string; items: Security[] | null }; // null：搜尋失敗

/** 以代號或名稱搜尋個股與 ETF。 */
export function SecurityPicker({
  value,
  onChange,
}: {
  value: Security | null;
  onChange: (security: Security | null) => void;
}) {
  const [text, setText] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const query = text.trim();

  useEffect(() => {
    if (!query) return;
    let stale = false;
    const timer = setTimeout(() => {
      searchSecurities(query).then(
        (items) => !stale && setResult({ query, items }),
        () => !stale && setResult({ query, items: null }),
      );
    }, 250);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [query]);

  if (value) {
    return (
      <div className="flex min-h-9 items-center justify-between gap-2 rounded-md border px-3 py-1">
        <SecurityLabel security={value} />
        <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>
          更換
        </Button>
      </div>
    );
  }

  const current = result?.query === query ? result : null;
  return (
    <Command shouldFilter={false} className="h-auto rounded-md border" label="搜尋股票或 ETF">
      <CommandInput value={text} onValueChange={setText} placeholder="輸入代號或名稱，例如 2330、0050" />
      {query && (
        <CommandList className="max-h-48">
          {!current ? (
            <p className="px-3 py-3 text-sm text-muted-foreground">搜尋中…</p>
          ) : current.items === null ? (
            <p className="px-3 py-3 text-sm text-destructive" role="alert">
              搜尋失敗，請稍後再試
            </p>
          ) : current.items.length === 0 ? (
            <p className="px-3 py-3 text-sm text-muted-foreground">
              找不到。只支援上市櫃個股與新台幣計價的 ETF。
            </p>
          ) : (
            current.items.map((s) => (
              <CommandItem key={s.code} value={s.code} onSelect={() => onChange(s)}>
                <SecurityLabel security={s} />
              </CommandItem>
            ))
          )}
        </CommandList>
      )}
    </Command>
  );
}

export function SecurityLabel({ security }: { security: Security }) {
  return (
    <span className="flex min-w-0 items-center gap-2 text-sm">
      <span className="font-mono text-muted-foreground">{security.code}</span>
      <span className="truncate font-medium">{security.name}</span>
      {security.kind === "etf" && <Badge variant="secondary">ETF</Badge>}
    </span>
  );
}
