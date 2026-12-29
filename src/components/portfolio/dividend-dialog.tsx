"use client";

import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatNumber } from "@/lib/format";
import { type PortfolioData, saveDividend } from "@/lib/member/portfolio";
import { estimateDividend, sharesHeldBefore, type Suggestion } from "@/lib/portfolio/dividends";
import type { Dividend, Security } from "@/lib/portfolio/types";
import { NOTE_MAX } from "@/lib/portfolio/validate";

import { Field, parseNumber } from "./field";
import { SecurityLabel, SecurityPicker } from "./security-picker";

/**
 * 三種用途：確認系統試算的股利（suggestion）、修改已入帳的（dividend）、手動新增（兩者都沒有）。
 */
export function DividendDialog({
  data,
  security: preset = null,
  suggestion = null,
  dividend = null,
  onClose,
}: {
  data: PortfolioData;
  security?: Security | null;
  suggestion?: Suggestion | null;
  dividend?: Dividend | null;
  onClose: () => void;
}) {
  const initial = dividend ?? suggestion;
  const [security, setSecurity] = useState<Security | null>(preset);
  const [date, setDate] = useState(initial?.ex_date ?? "");
  const [cash, setCash] = useState(initial ? String(initial.cash ?? "") : "");
  const [stock, setStock] = useState(initial ? String(initial.stock_shares ?? "") : "0");
  const [note, setNote] = useState(dividend?.note ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const code = security?.code ?? "";
  const others = data.dividends.filter((d) => d.id !== dividend?.id);
  const held = code && date ? sharesHeldBefore(data.transactions, others, code, date) : 0;
  const event = data.exEvents.find((e) => e.code === code && e.trade_date === date);
  const estimate = event && held > 0 ? estimateDividend(event, held, data.transactions) : null;
  const differs =
    estimate !== null &&
    ((estimate.cash !== null && String(estimate.cash) !== cash.trim()) ||
      (estimate.stock_shares !== null && String(estimate.stock_shares) !== stock.trim()));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const result = await saveDividend(dividend?.id ?? null, {
      code,
      ex_date: date,
      cash: parseNumber(cash),
      stock_shares: parseNumber(stock),
      note,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    toast.success(dividend ? "已修改股利" : `已入帳 ${security!.name} 的股利`);
    onClose();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{dividend ? "修改股利" : suggestion ? "確認股利" : "新增股利"}</DialogTitle>
          <DialogDescription>
            請填實際入帳的金額：股利通常會先扣匯費，單筆滿 2 萬元還可能扣二代健保補充保費。
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => void submit(e)}
          onChange={() => setError(null)}
          className="flex flex-col gap-4"
          noValidate
        >
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">股票</span>
            {initial && security ? (
              <SecurityLabel security={security} />
            ) : (
              <SecurityPicker value={security} onChange={setSecurity} />
            )}
          </div>
          <Field
            id="dv-date"
            label="除權息日"
            hint={code && date ? `除權息前持有 ${formatNumber(held, 0)} 股` : "不是股利發放日"}
          >
            <Input
              id="dv-date"
              type="date"
              value={date}
              disabled={initial !== null}
              onChange={(e) => setDate(e.target.value)}
              aria-describedby="dv-date-hint"
            />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field id="dv-cash" label="現金股利（元）">
              <Input
                id="dv-cash"
                inputMode="numeric"
                value={cash}
                onChange={(e) => setCash(e.target.value)}
              />
            </Field>
            <Field id="dv-stock" label="配股（股）">
              <Input
                id="dv-stock"
                inputMode="numeric"
                value={stock}
                onChange={(e) => setStock(e.target.value)}
              />
            </Field>
          </div>
          {estimate?.giftRecorded && (
            <p className="text-xs text-muted-foreground">
              你已經用 0 元買進記錄過配股，這裡的配股請保持 0，才不會重複計算。
            </p>
          )}
          {differs && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted px-3 py-2 text-sm">
              <span>
                依目前持股試算：
                {[
                  estimate.cash !== null && `現金 ${formatNumber(estimate.cash, 0)} 元`,
                  estimate.stock_shares !== null && `配股 ${formatNumber(estimate.stock_shares, 0)} 股`,
                ]
                  .filter(Boolean)
                  .join("、")}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  if (estimate.cash !== null) setCash(String(estimate.cash));
                  if (estimate.stock_shares !== null) setStock(String(estimate.stock_shares));
                }}
              >
                套用
              </Button>
            </div>
          )}
          <Field id="dv-note" label="備註（選填）">
            <Input id="dv-note" value={note} maxLength={NOTE_MAX} onChange={(e) => setNote(e.target.value)} />
          </Field>
          {error && (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="submit" disabled={busy}>
              {busy ? "儲存中…" : dividend ? "儲存" : "入帳"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
