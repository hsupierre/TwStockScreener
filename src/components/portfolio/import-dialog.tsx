"use client";

import { useMemo, useState } from "react";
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
import { decodeCsv, downloadCsv } from "@/lib/csv";
import { formatNumber } from "@/lib/format";
import { importTransactions, prepareImport, TRANSACTIONS_LIMIT } from "@/lib/member/portfolio";
import { parseTransactions, templateCsv } from "@/lib/portfolio/csv";
import { type ImportContext, type ImportPlan, planImport } from "@/lib/portfolio/import-plan";
import { cn } from "@/lib/utils";

import { scroller, td, th } from "./parts";

const MAX_BYTES = 5 * 1024 * 1024;
const PREVIEW = 100;
const ERRORS = 30;

/** 匯入交易：選檔或貼上 → 預覽 → 確認後才寫入。檔案只在瀏覽器裡解析。 */
export function ImportDialog({ onClose }: { onClose: () => void }) {
  const [context, setContext] = useState<ImportContext | null>(null);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>匯入交易</DialogTitle>
          <DialogDescription>
            {context
              ? "確認內容後再匯入，現有的交易不會被修改。"
              : "檔案只在你的瀏覽器裡讀取，不會上傳原始檔。"}
          </DialogDescription>
        </DialogHeader>
        {context ? (
          <Preview context={context} onBack={() => setContext(null)} onClose={onClose} />
        ) : (
          <Source onReady={setContext} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function Source({ onReady }: { onReady: (context: ImportContext) => void }) {
  const [pasted, setPasted] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function read(text: string) {
    const parsed = parseTransactions(text);
    if (!parsed.ok) return parsed.message;
    const prepared = await prepareImport(parsed.trades, parsed.errors);
    if (!prepared.ok) return prepared.message;
    onReady(prepared.value);
    return null;
  }

  async function run(load: () => Promise<string | null>) {
    setBusy(true);
    setError(null);
    const message = await load().catch(() => "讀取檔案失敗，請再試一次");
    setBusy(false);
    setError(message);
  }

  const readFile = (file: File) =>
    run(async () => {
      if (file.size > MAX_BYTES) return "檔案太大（上限 5 MB）";
      const decoded = decodeCsv(await file.arrayBuffer());
      return decoded.ok ? read(decoded.text) : decoded.message;
    });

  return (
    <div className="flex min-h-0 flex-col gap-4 overflow-y-auto">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="import-file" className="text-sm font-medium">
          選擇 CSV 檔
        </label>
        <input
          id="import-file"
          type="file"
          accept=".csv,.txt,.tsv,text/csv,text/plain"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = ""; // 修正後可以再選同一個檔案
            if (file) void readFile(file);
          }}
          className="w-full rounded-md border p-2 text-sm file:mr-3 file:rounded file:border-0 file:bg-secondary file:px-3 file:py-1.5 file:text-secondary-foreground"
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="import-text" className="text-sm font-medium">
          或從 Excel、券商網頁複製表格後貼上（要包含欄位名稱）
        </label>
        <textarea
          id="import-text"
          rows={5}
          value={pasted}
          onChange={(e) => setPasted(e.target.value)}
          className="w-full rounded-md border bg-transparent p-2 font-mono text-xs"
        />
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          disabled={busy || !pasted.trim()}
          onClick={() => void run(() => read(pasted))}
        >
          讀取貼上的內容
        </Button>
      </div>
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      <div className="flex flex-col gap-1 text-xs text-muted-foreground">
        <p>
          必要欄位：成交日期、代號（或名稱）、買賣、股數、成交價。手續費、證交稅、備註可以省略，沒有費用時依你的手續費設定試算。
        </p>
        <p>日期可用西元或民國年。不支援融資融券；減資、股票面額變更要自行補記。</p>
        <Button
          variant="link"
          size="sm"
          className="h-auto self-start p-0"
          onClick={() => downloadCsv("交易匯入範本.csv", templateCsv())}
        >
          下載範本
        </Button>
      </div>
    </div>
  );
}

function Preview({
  context,
  onBack,
  onClose,
}: {
  context: ImportContext;
  onBack: () => void;
  onClose: () => void;
}) {
  const [includeDuplicates, setIncludeDuplicates] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const plan = useMemo(() => planImport(context, includeDuplicates), [context, includeDuplicates]);
  const count = plan.items.length;
  const overLimit = context.existing.length + count > TRANSACTIONS_LIMIT;

  async function confirm() {
    setBusy(true);
    const result = await importTransactions(plan.items.map((i) => i.input));
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    toast.success(`已匯入 ${formatNumber(count, 0)} 筆交易`);
    onClose();
  }

  return (
    <>
      <div className="flex min-h-0 flex-col gap-4 overflow-y-auto">
        <p className="text-sm" aria-live="polite">
          可匯入 <strong className="tabular text-base">{formatNumber(count, 0)}</strong> 筆
          {plan.duplicates > 0 && `，${formatNumber(plan.duplicates, 0)} 筆和現有交易相同`}
        </p>
        {plan.duplicates > 0 && (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={includeDuplicates}
              onChange={(e) => setIncludeDuplicates(e.target.checked)}
            />
            相同的交易也要匯入（同一天真的有兩筆一樣的才需要）
          </label>
        )}
        {plan.notices.map((n) => (
          <p key={n} className="text-sm">
            {n}
          </p>
        ))}
        {plan.errors.length > 0 && (
          <section
            aria-labelledby="import-errors"
            className="rounded-md border border-destructive/50 p-3 text-sm"
          >
            <h3 id="import-errors" className="font-medium text-destructive">
              以下不會匯入
            </h3>
            <ul className="mt-1 flex flex-col gap-0.5">
              {plan.errors.slice(0, ERRORS).map((e, i) => (
                <li key={i}>
                  第 {e.line} 列・{e.message}
                </li>
              ))}
            </ul>
            {plan.errors.length > ERRORS && <p>還有 {plan.errors.length - ERRORS} 項</p>}
          </section>
        )}
        {count > 0 && <PreviewTable plan={plan} />}
        {(error || overLimit) && (
          <p className="text-sm text-destructive" role="alert">
            {error ??
              `交易紀錄最多 ${formatNumber(TRANSACTIONS_LIMIT, 0)} 筆，目前已有 ${formatNumber(context.existing.length, 0)} 筆`}
          </p>
        )}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onBack} disabled={busy}>
          重新選擇
        </Button>
        <Button onClick={() => void confirm()} disabled={busy || count === 0 || overLimit}>
          {busy ? "匯入中…" : `匯入 ${formatNumber(count, 0)} 筆`}
        </Button>
      </DialogFooter>
    </>
  );
}

function PreviewTable({ plan: { items } }: { plan: ImportPlan }) {
  return (
    <div className="flex flex-col gap-1">
      <div className={cn(scroller, "shrink-0")}>
        <table className="tabular w-full min-w-max border-separate border-spacing-0 text-right text-sm">
          <caption className="sr-only">即將匯入的交易</caption>
          <thead className="bg-muted/60">
            <tr>
              {["日期", "股票", "買賣"].map((h) => (
                <th key={h} scope="col" className={cn(th, "text-left")}>
                  {h}
                </th>
              ))}
              {["股數", "成交價", "手續費", "證交稅"].map((h) => (
                <th key={h} scope="col" className={th}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.slice(0, PREVIEW).map(({ line, name, estimated, input: t }) => (
              <tr key={line ?? `${t.code}-${t.trade_date}`}>
                <td className={cn(td, "text-left")}>{t.trade_date}</td>
                <td className={cn(td, "text-left")}>
                  <span className="font-mono text-xs text-muted-foreground">{t.code}</span> {name}
                </td>
                <td className={cn(td, "text-left font-medium", t.side === "buy" ? "text-up" : "text-down")}>
                  {line === null ? "分割" : t.side === "buy" ? "買進" : "賣出"}
                </td>
                <td className={td}>{formatNumber(t.shares, 0)}</td>
                <td className={td}>{formatNumber(t.price, 2)}</td>
                <td className={td}>
                  {formatNumber(t.fee, 0)}
                  {estimated && "*"}
                </td>
                <td className={td}>{formatNumber(t.tax, 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        {items.length > PREVIEW && `只顯示前 ${PREVIEW} 筆，共 ${formatNumber(items.length, 0)} 筆。`}
        {items.some((i) => i.estimated) && "* 檔案沒有完整的手續費或證交稅，依你的手續費設定試算。"}
      </p>
    </div>
  );
}
