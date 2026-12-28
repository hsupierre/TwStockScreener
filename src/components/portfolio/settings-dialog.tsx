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
import { saveSettings } from "@/lib/member/portfolio";
import type { FeeSettings } from "@/lib/portfolio/types";

import { Field, parseNumber } from "./field";

/** 折數與倍率互換；四捨五入到資料庫的 3 位小數，避免 0.28 × 10 = 2.8000000000000003。 */
const toZhe = (discount: number) => String(Number((discount * 10).toFixed(2)));
const fromZhe = (zhe: number) => Number((zhe / 10).toFixed(3));

export function SettingsDialog({ settings, onClose }: { settings: FeeSettings; onClose: () => void }) {
  const [zhe, setZhe] = useState(toZhe(settings.fee_discount));
  const [minFee, setMinFee] = useState(String(settings.min_fee));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const result = await saveSettings({
      fee_discount: fromZhe(parseNumber(zhe)),
      min_fee: parseNumber(minFee),
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    toast.success("已儲存手續費設定");
    onClose();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form
          onSubmit={(e) => void submit(e)}
          onChange={() => setError(null)}
          className="flex flex-col gap-4"
        >
          <DialogHeader>
            <DialogTitle>手續費設定</DialogTitle>
            <DialogDescription>
              用來試算新的交易和未實現損益的賣出費用，不會改變已儲存的紀錄。
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-4">
            <Field id="fee-discount" label="手續費折扣（折）" hint="6 折填 6，2.8 折填 2.8，沒有折扣填 10">
              <Input
                id="fee-discount"
                inputMode="decimal"
                value={zhe}
                onChange={(e) => setZhe(e.target.value)}
                aria-describedby="fee-discount-hint"
              />
            </Field>
            <Field id="fee-min" label="最低手續費（元）" hint="整股通常是 20 元，請以你的券商為準">
              <Input
                id="fee-min"
                inputMode="numeric"
                value={minFee}
                onChange={(e) => setMinFee(e.target.value)}
                aria-describedby="fee-min-hint"
              />
            </Field>
          </div>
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
      </DialogContent>
    </Dialog>
  );
}
