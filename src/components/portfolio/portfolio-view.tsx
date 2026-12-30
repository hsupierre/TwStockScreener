"use client";

import { Download, Pencil, Plus, Settings, Trash2, Upload, Wallet } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { MemberGate } from "@/components/member/member-gate";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { csvDate, downloadCsv } from "@/lib/csv";
import { EMPTY, formatNumber, formatPercent } from "@/lib/format";
import {
  deleteDividend,
  deleteTransaction,
  type PortfolioData,
  reloadPortfolio,
  TRANSACTIONS_LIMIT,
  usePortfolio,
} from "@/lib/member/portfolio";
import { type Holding, type PortfolioSummary, sortTransactions, summarize } from "@/lib/portfolio/compute";
import { transactionsCsv } from "@/lib/portfolio/csv";
import { suggestDividends } from "@/lib/portfolio/dividends";
import type { Dividend, Quote, Security, Transaction } from "@/lib/portfolio/types";
import { cn } from "@/lib/utils";

import { DividendsSection } from "./dividends-section";
import { HistorySection } from "./history-section";
import { ImportDialog } from "./import-dialog";
import { SecurityCell, scroller, signed, TableSection, td, th, trend } from "./parts";
import { SettingsDialog } from "./settings-dialog";
import { TransactionDialog } from "./transaction-dialog";

const PAGE = 50;
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Taipei" });

type Editing = { transaction: Transaction | null; security: Security | null };

export function PortfolioView() {
  const portfolio = usePortfolio();
  return (
    <MemberGate status={portfolio.status} onRetry={reloadPortfolio} what="我的持倉">
      <PortfolioContent data={portfolio.data} />
    </MemberGate>
  );
}

function PortfolioContent({ data }: { data: PortfolioData }) {
  const { transactions, quotes, settings, dividends, exEvents } = data;
  const summary = useMemo(
    () => summarize(transactions, quotes, settings, dividends),
    [transactions, quotes, settings, dividends],
  );
  const suggestions = useMemo(
    () => suggestDividends(transactions, dividends, exEvents, today()),
    [transactions, dividends, exEvents],
  );
  const [removingDividend, setRemovingDividend] = useState<Dividend | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [removing, setRemoving] = useState<Transaction | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [importing, setImporting] = useState(false);

  const add = (security: Security | null = null) => setEditing({ transaction: null, security });
  const edit = (t: Transaction) => {
    const q = quotes[t.code];
    setEditing({
      transaction: t,
      // 報價讀取失敗時仍可修改；代號 00 開頭的是 ETF
      security: q ?? { code: t.code, name: t.code, kind: t.code.startsWith("00") ? "etf" : "stock" },
    });
  };

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {summary.priceDate
            ? `以 ${summary.priceDate} 收盤價計算，不是即時報價`
            : "以每日收盤價計算，不是即時報價"}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setImporting(true)}>
            <Upload aria-hidden />
            匯入 CSV
          </Button>
          <Button variant="outline" size="sm" onClick={() => setSettingsOpen(true)}>
            <Settings aria-hidden />
            手續費設定
          </Button>
          <Button size="sm" onClick={() => add()}>
            <Plus aria-hidden />
            新增交易
          </Button>
        </div>
      </div>

      {transactions.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-md border px-4 py-16 text-center">
          <Wallet className="size-8 text-muted-foreground" aria-hidden />
          <p className="font-medium">還沒有交易紀錄</p>
          <p className="text-sm text-muted-foreground">
            記錄買進和賣出，系統會自動計算均價與損益。支援上市櫃個股與 ETF。
          </p>
          <Button onClick={() => add()}>新增第一筆交易</Button>
          <p className="text-sm text-muted-foreground">交易很多的話，可以用上方的「匯入 CSV」一次加入。</p>
        </div>
      ) : (
        <>
          <SummaryCards summary={summary} />
          <Notices summary={summary} />
          <HistorySection data={data} pending={suggestions.length} />
          <DividendsSection
            data={data}
            suggestions={suggestions}
            heldByDividend={summary.heldByDividend}
            onDelete={setRemovingDividend}
          >
            <Holdings holdings={summary.holdings} priceDate={summary.priceDate} onTrade={add} />
          </DividendsSection>
          <Transactions
            transactions={transactions}
            quotes={quotes}
            realizedById={summary.realizedById}
            onEdit={edit}
            onDelete={setRemoving}
          />
        </>
      )}

      {editing && <TransactionDialog {...editing} onClose={() => setEditing(null)} />}
      {importing && <ImportDialog onClose={() => setImporting(false)} />}
      {settingsOpen && <SettingsDialog settings={settings} onClose={() => setSettingsOpen(false)} />}
      {removing && (
        <DeleteDialog
          title="刪除交易"
          description={`確定要刪除 ${removing.trade_date} ${removing.side === "buy" ? "買進" : "賣出"} ${quotes[removing.code]?.name ?? removing.code} ${formatNumber(removing.shares, 0)} 股嗎？均價與損益會重新計算，刪除後無法復原。`}
          remove={() => deleteTransaction(removing.id)}
          done="已刪除交易"
          onClose={() => setRemoving(null)}
        />
      )}
      {removingDividend && (
        <DeleteDialog
          title="刪除股利"
          description={`確定要刪除 ${quotes[removingDividend.code]?.name ?? removingDividend.code} ${removingDividend.ex_date} 的股利嗎？如果是系統試算的股利，會重新出現在「待確認股利」。`}
          remove={() => deleteDividend(removingDividend.id)}
          done="已刪除股利"
          onClose={() => setRemovingDividend(null)}
        />
      )}
    </div>
  );
}

function SummaryCards({ summary: s }: { summary: PortfolioSummary }) {
  const cards = [
    {
      label: "總市值",
      value: formatNumber(s.marketValue, 0),
      note: `成本 ${formatNumber(s.cost, 0)}`,
      tone: "",
    },
    {
      label: "未實現損益",
      value: signed(s.unrealized),
      note: formatPercent(s.returnPct, 2, { signed: true }),
      tone: trend(s.unrealized),
    },
    {
      label: "當日損益",
      value: signed(s.dayChange),
      note: s.priceDate ?? EMPTY,
      tone: trend(s.dayChange),
    },
    { label: "已實現損益", value: signed(s.realized), note: "累計，已扣手續費與稅", tone: trend(s.realized) },
    { label: "現金股利", value: formatNumber(s.dividends, 0), note: "累計已入帳", tone: "" },
    {
      label: "含息總損益",
      value: signed(s.totalProfit),
      note: "未實現＋已實現＋股利",
      tone: trend(s.totalProfit),
    },
  ];
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3" aria-label="持倉總覽">
      {cards.map((c) => (
        <div key={c.label} className="flex min-w-0 flex-col gap-1 rounded-md border p-3 sm:p-4">
          <dt className="text-sm text-muted-foreground">{c.label}</dt>
          <dd className={cn("tabular text-lg font-semibold break-all sm:text-2xl", c.tone)}>{c.value}</dd>
          <dd className="tabular text-xs text-muted-foreground">{c.note}</dd>
        </div>
      ))}
    </dl>
  );
}

function Notices({ summary: s }: { summary: PortfolioSummary }) {
  return (
    <div className="-mt-4 flex flex-col gap-1 text-xs text-muted-foreground">
      {s.oversell && (
        <p className="text-sm text-destructive" role="alert">
          {s.oversell.code} 在 {s.oversell.trade_date} 的賣出超過持有股數，這筆沒有計入，請檢查交易紀錄。
        </p>
      )}
      {s.unpriced > 0 && <p>{s.unpriced} 檔沒有收盤價（例如已下市），未計入市值與未實現損益。</p>}
      <p>
        未實現損益已扣除預估的賣出手續費與證交稅，不含股利；含息報酬率會加上目前持股已入帳的現金股利，部分賣出後依比例計算。配股入帳後會增加股數、降低均價。數字僅供參考，請以券商對帳單為準。
      </p>
    </div>
  );
}

function Holdings({
  holdings,
  priceDate,
  onTrade,
}: {
  holdings: readonly Holding[];
  priceDate: string | null;
  onTrade: (security: Security) => void;
}) {
  return (
    <TableSection
      id="holdings"
      title="目前持股"
      extra={<span className="text-sm text-muted-foreground">{holdings.length} 檔</span>}
    >
      {holdings.length === 0 ? (
        <p className="rounded-md border px-4 py-8 text-center text-sm text-muted-foreground">
          目前沒有持股（已全部賣出）
        </p>
      ) : (
        <div className={scroller}>
          <table className="tabular w-full min-w-max border-separate border-spacing-0 text-right text-sm">
            <caption className="sr-only">目前持股與未實現損益</caption>
            <thead className="bg-muted/60">
              <tr>
                <th scope="col" className={cn(th, "sticky left-0 bg-muted text-left")}>
                  股票
                </th>
                {["股數", "均價", "現價", "市值", "未實現損益", "報酬率", "股利", "含息報酬率", "占比"].map(
                  (h) => (
                    <th key={h} scope="col" className={th}>
                      {h}
                    </th>
                  ),
                )}
                <th scope="col" className={th}>
                  <span className="sr-only">操作</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {holdings.map((h) => (
                <tr key={h.code} className="hover:bg-muted/40">
                  <th scope="row" className={cn(td, "sticky left-0 bg-background text-left font-normal")}>
                    <SecurityCell code={h.code} name={h.name} etf={h.quote?.kind === "etf"} />
                  </th>
                  <td className={td}>{formatNumber(h.shares, 0)}</td>
                  <td className={td}>{formatNumber(h.avgCost, 2)}</td>
                  <td className={td}>
                    {formatNumber(h.quote?.close, 2)}
                    {h.quote?.price_date && h.quote.price_date !== priceDate && (
                      <span className="block text-xs text-muted-foreground">{h.quote.price_date}</span>
                    )}
                  </td>
                  <td className={td}>{formatNumber(h.marketValue, 0)}</td>
                  <td className={cn(td, "font-medium", trend(h.unrealized))}>{signed(h.unrealized)}</td>
                  <td className={cn(td, trend(h.unrealized))}>
                    {formatPercent(h.returnPct, 2, { signed: true })}
                  </td>
                  <td className={td}>{formatNumber(h.dividends, 0)}</td>
                  <td className={cn(td, trend(h.unrealized === null ? null : h.unrealized + h.dividends))}>
                    {formatPercent(h.totalReturnPct, 2, { signed: true })}
                  </td>
                  <td className={td}>{formatPercent(h.weight, 1)}</td>
                  <td className={td}>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`記錄 ${h.name} 的交易`}
                      onClick={() => onTrade({ code: h.code, name: h.name, kind: h.quote?.kind ?? "stock" })}
                    >
                      買賣
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </TableSection>
  );
}

function Transactions({
  transactions,
  quotes,
  realizedById,
  onEdit,
  onDelete,
}: {
  transactions: readonly Transaction[];
  quotes: Readonly<Record<string, Quote>>;
  realizedById: ReadonlyMap<string, number>;
  onEdit: (t: Transaction) => void;
  onDelete: (t: Transaction) => void;
}) {
  const [visible, setVisible] = useState(PAGE);
  const newestFirst = useMemo(() => sortTransactions(transactions).reverse(), [transactions]);
  return (
    <TableSection
      id="transactions"
      title="交易紀錄"
      extra={
        <div className="flex items-center gap-3">
          <span className="text-sm text-muted-foreground">
            {formatNumber(transactions.length, 0)}／{formatNumber(TRANSACTIONS_LIMIT, 0)} 筆
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              downloadCsv(
                `交易紀錄_${csvDate()}.csv`,
                transactionsCsv(transactions, (c) => quotes[c]?.name),
              )
            }
          >
            <Download aria-hidden />
            匯出 CSV
          </Button>
        </div>
      }
    >
      <div className={scroller}>
        <table className="tabular w-full min-w-max border-separate border-spacing-0 text-right text-sm">
          <caption className="sr-only">交易紀錄，新的在前</caption>
          <thead className="bg-muted/60">
            <tr>
              {["日期", "股票", "買賣"].map((h) => (
                <th key={h} scope="col" className={cn(th, "text-left")}>
                  {h}
                </th>
              ))}
              {["股數", "成交價", "手續費", "證交稅", "已實現損益"].map((h) => (
                <th key={h} scope="col" className={th}>
                  {h}
                </th>
              ))}
              <th scope="col" className={cn(th, "text-left")}>
                備註
              </th>
              <th scope="col" className={th}>
                <span className="sr-only">操作</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {newestFirst.slice(0, visible).map((t) => {
              const q = quotes[t.code];
              const name = q?.name ?? t.code;
              const label = `${t.trade_date} ${name} ${t.side === "buy" ? "買進" : "賣出"}`;
              const realized = realizedById.get(t.id) ?? null;
              return (
                <tr key={t.id} className="hover:bg-muted/40">
                  <td className={cn(td, "text-left")}>{t.trade_date}</td>
                  <td className={cn(td, "text-left")}>
                    <SecurityCell code={t.code} name={name} etf={q?.kind === "etf"} />
                  </td>
                  <td className={cn(td, "text-left font-medium", t.side === "buy" ? "text-up" : "text-down")}>
                    {t.side === "buy" ? "買進" : "賣出"}
                  </td>
                  <td className={td}>{formatNumber(t.shares, 0)}</td>
                  <td className={td}>{formatNumber(t.price, 2)}</td>
                  <td className={td}>{formatNumber(t.fee, 0)}</td>
                  <td className={td}>{t.side === "sell" ? formatNumber(t.tax, 0) : EMPTY}</td>
                  <td className={cn(td, trend(realized))}>{signed(realized)}</td>
                  <td className={cn(td, "max-w-48 truncate text-left text-muted-foreground")} title={t.note}>
                    {t.note}
                  </td>
                  <td className={td}>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`修改 ${label}`}
                      onClick={() => onEdit(t)}
                    >
                      <Pencil aria-hidden />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`刪除 ${label}`}
                      onClick={() => onDelete(t)}
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {newestFirst.length > visible && (
        <Button variant="outline" className="self-center" onClick={() => setVisible((v) => v + PAGE)}>
          顯示更多（還有 {formatNumber(newestFirst.length - visible, 0)} 筆）
        </Button>
      )}
    </TableSection>
  );
}

function DeleteDialog({
  title,
  description,
  remove,
  done,
  onClose,
}: {
  title: string;
  description: string;
  remove: () => ReturnType<typeof deleteTransaction>;
  /** 成功後的訊息 */
  done: string;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  async function confirm() {
    setBusy(true);
    const result = await remove();
    setBusy(false);
    if (!result.ok) {
      toast.error(result.message);
      return;
    }
    toast.success(done);
    onClose();
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">取消</Button>
          </DialogClose>
          <Button variant="destructive" onClick={() => void confirm()} disabled={busy}>
            {busy ? "刪除中…" : "刪除"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
