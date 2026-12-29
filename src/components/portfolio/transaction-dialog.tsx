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
import { reloadPortfolio, saveTransaction, usePortfolio } from "@/lib/member/portfolio";
import { estimateCosts } from "@/lib/portfolio/fees";
import type { FeeSettings, Security, Side, Transaction } from "@/lib/portfolio/types";
import { NOTE_MAX } from "@/lib/portfolio/validate";
import { cn } from "@/lib/utils";

import { Field, parseNumber } from "./field";
import { SecurityPicker } from "./security-picker";

const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Taipei" });

/** 新增或修改一筆交易。元件掛載時才讀取持倉資料，個股頁不會提前發出請求。 */
export function TransactionDialog({
  onClose,
  transaction = null,
  security = null,
}: {
  onClose: () => void;
  /** 修改既有的交易；null 為新增 */
  transaction?: Transaction | null;
  /** 預先選好的股票 */
  security?: Security | null;
}) {
  const portfolio = usePortfolio();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{transaction ? "修改交易" : "新增交易"}</DialogTitle>
          <DialogDescription>手續費和證交稅會自動試算，可以改成對帳單上的金額。</DialogDescription>
        </DialogHeader>
        {portfolio.status === "ready" ? (
          <TransactionForm
            transaction={transaction}
            security={security}
            settings={portfolio.data.settings}
            onDone={onClose}
          />
        ) : portfolio.status === "error" ? (
          <div className="flex flex-col items-center gap-3 py-8" role="alert">
            <p className="text-sm">持倉資料讀取失敗</p>
            <Button variant="outline" onClick={reloadPortfolio}>
              重試
            </Button>
          </div>
        ) : (
          <div className="h-64 animate-pulse rounded bg-muted" aria-busy="true" aria-label="載入中" />
        )}
      </DialogContent>
    </Dialog>
  );
}

function TransactionForm({
  transaction: t,
  security: preset,
  settings,
  onDone,
}: {
  transaction: Transaction | null;
  security: Security | null;
  settings: FeeSettings;
  onDone: () => void;
}) {
  const [security, setSecurity] = useState<Security | null>(preset);
  const [side, setSide] = useState<Side>(t?.side ?? "buy");
  const [date, setDate] = useState(t?.trade_date ?? today);
  const [shares, setShares] = useState(t ? String(t.shares) : "");
  const [price, setPrice] = useState(t ? String(t.price) : "");
  // null：使用試算值；修改既有交易時保留原本的金額
  const [fee, setFee] = useState<string | null>(t ? String(t.fee) : null);
  const [tax, setTax] = useState<string | null>(t && t.side === "sell" ? String(t.tax) : null);
  const [note, setNote] = useState(t?.note ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const sharesValue = parseNumber(shares);
  const priceValue = parseNumber(price);
  const estimate =
    security && sharesValue > 0 && priceValue >= 0
      ? estimateCosts(
          {
            code: security.code,
            kind: security.kind,
            side,
            trade_date: date,
            price: priceValue,
            shares: sharesValue,
          },
          settings,
        )
      : null;
  const feeText = fee ?? (estimate ? String(estimate.fee) : "");
  const taxText = tax ?? (estimate ? String(estimate.tax) : "");
  const feeValue = parseNumber(feeText);
  const taxValue = side === "sell" ? parseNumber(taxText) : 0;
  const total = estimate
    ? side === "buy"
      ? estimate.amount + feeValue
      : estimate.amount - feeValue - taxValue
    : NaN;
  const manual = fee !== null || (side === "sell" && tax !== null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const result = await saveTransaction(t?.id ?? null, {
      code: security?.code ?? "",
      side,
      trade_date: date,
      shares: sharesValue,
      price: priceValue,
      fee: feeValue,
      tax: taxValue,
      note,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    toast.success(t ? "已修改交易" : `已新增 ${security!.name} 的${side === "buy" ? "買進" : "賣出"}紀錄`);
    onDone();
  }

  return (
    <form
      onSubmit={(e) => void submit(e)}
      onChange={() => setError(null)}
      className="flex flex-col gap-4"
      noValidate
    >
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">股票</span>
        <SecurityPicker value={security} onChange={setSecurity} />
      </div>

      <fieldset className="grid grid-cols-2 gap-2">
        <legend className="mb-1.5 text-sm font-medium">買賣</legend>
        {(["buy", "sell"] as const).map((s) => (
          <label
            key={s}
            className={cn(
              "flex h-9 cursor-pointer items-center justify-center rounded-md border text-sm font-medium has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50",
              side === s
                ? s === "buy"
                  ? "border-up bg-up/10 text-up"
                  : "border-down bg-down/10 text-down"
                : "text-muted-foreground hover:bg-muted",
            )}
          >
            <input
              type="radio"
              name="side"
              value={s}
              checked={side === s}
              onChange={() => setSide(s)}
              className="sr-only"
            />
            {s === "buy" ? "買進" : "賣出"}
          </label>
        ))}
      </fieldset>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Field id="tx-date" label="成交日期">
          <Input
            id="tx-date"
            type="date"
            value={date}
            max={today()}
            onChange={(e) => setDate(e.target.value)}
          />
        </Field>
        <Field
          id="tx-shares"
          label="股數"
          hint={
            sharesValue >= 1000
              ? `= ${formatNumber(sharesValue / 1000, sharesValue % 1000 ? 3 : 0)} 張`
              : "1 張 = 1,000 股"
          }
        >
          <Input
            id="tx-shares"
            inputMode="numeric"
            value={shares}
            onChange={(e) => setShares(e.target.value)}
            placeholder="1000"
            aria-describedby="tx-shares-hint"
          />
        </Field>
        <Field id="tx-price" label="成交價" hint={side === "buy" ? "股票分割增加的股數請填 0" : undefined}>
          <Input
            id="tx-price"
            inputMode="decimal"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder="0.00"
          />
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <Field id="tx-fee" label="手續費">
          <Input id="tx-fee" inputMode="numeric" value={feeText} onChange={(e) => setFee(e.target.value)} />
        </Field>
        {side === "sell" && (
          <Field id="tx-tax" label="證交稅" hint="當沖減半請自行修改">
            <Input id="tx-tax" inputMode="numeric" value={taxText} onChange={(e) => setTax(e.target.value)} />
          </Field>
        )}
      </div>
      {manual && (
        <Button
          type="button"
          variant="link"
          size="sm"
          className="h-auto self-start p-0"
          onClick={() => {
            setFee(null);
            setTax(null);
          }}
        >
          重新試算手續費{side === "sell" && "和證交稅"}
        </Button>
      )}

      <Field id="tx-note" label="備註（選填）">
        <Input id="tx-note" value={note} maxLength={NOTE_MAX} onChange={(e) => setNote(e.target.value)} />
      </Field>

      <p className="flex items-baseline justify-between rounded-md bg-muted px-3 py-2 text-sm">
        <span>{side === "buy" ? "應付金額" : "應收金額"}</span>
        <strong className="tabular text-base">{formatNumber(total, 0)} 元</strong>
      </p>
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button type="submit" disabled={busy}>
          {busy ? "儲存中…" : "儲存"}
        </Button>
      </DialogFooter>
    </form>
  );
}
