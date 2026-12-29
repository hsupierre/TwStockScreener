"use client";

import { Pencil, Plus, Trash2 } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EMPTY, formatNumber } from "@/lib/format";
import { addDividends, type PortfolioData } from "@/lib/member/portfolio";
import { isComplete, isSkipped, type Suggestion, toDividendInput } from "@/lib/portfolio/dividends";
import type { Dividend, Security } from "@/lib/portfolio/types";
import { cn } from "@/lib/utils";

import { DividendDialog } from "./dividend-dialog";
import { SecurityCell, scroller, TableSection, td, th } from "./parts";

const PENDING_PAGE = 10;
const RECORDS_PAGE = 30;

type Editing = {
  security: Security | null;
  suggestion: Suggestion | null;
  dividend: Dividend | null;
};

/** 待確認的股利與已入帳的紀錄；children（目前持股）放在兩者之間。 */
export function DividendsSection({
  data,
  suggestions,
  heldByDividend,
  onDelete,
  children,
}: {
  data: PortfolioData;
  suggestions: readonly Suggestion[];
  heldByDividend: ReadonlyMap<string, number>;
  onDelete: (d: Dividend) => void;
  children: ReactNode;
}) {
  const [editing, setEditing] = useState<Editing | null>(null);
  const securityOf = (code: string): Security =>
    data.quotes[code] ?? { code, name: code, kind: code.startsWith("00") ? "etf" : "stock" };
  return (
    <>
      {suggestions.length > 0 && (
        <Pending
          suggestions={suggestions}
          securityOf={securityOf}
          onEdit={(s) => setEditing({ security: securityOf(s.code), suggestion: s, dividend: null })}
        />
      )}
      {children}
      <Records
        dividends={data.dividends}
        heldByDividend={heldByDividend}
        securityOf={securityOf}
        onAdd={() => setEditing({ security: null, suggestion: null, dividend: null })}
        onEdit={(d) => setEditing({ security: securityOf(d.code), suggestion: null, dividend: d })}
        onDelete={onDelete}
      />
      {editing && <DividendDialog data={data} {...editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function Pending({
  suggestions,
  securityOf,
  onEdit,
}: {
  suggestions: readonly Suggestion[];
  securityOf: (code: string) => Security;
  onEdit: (s: Suggestion) => void;
}) {
  const [visible, setVisible] = useState(PENDING_PAGE);
  const [busy, setBusy] = useState(false);
  const complete = suggestions.filter(isComplete);

  async function record(list: readonly Suggestion[], message: string) {
    setBusy(true);
    const result = await addDividends(list.map(toDividendInput));
    setBusy(false);
    if (result.ok) toast.success(message);
    else toast.error(result.message);
  }

  return (
    <TableSection
      id="pending-dividends"
      title="待確認股利"
      extra={
        complete.length > 1 && (
          <Button
            size="sm"
            disabled={busy}
            onClick={() => void record(complete, `已入帳 ${complete.length} 筆股利`)}
          >
            全部入帳（{complete.length} 筆）
          </Button>
        )
      }
    >
      <p className="text-sm text-muted-foreground">
        依除權息資料與你當時的持股試算，尚未扣除匯費與補充保費。金額不同時，請按「修改」填入實際入帳金額。
      </p>
      <div className={scroller}>
        <table className="tabular w-full min-w-max border-separate border-spacing-0 text-right text-sm">
          <caption className="sr-only">待確認股利</caption>
          <thead className="bg-muted/60">
            <tr>
              <th scope="col" className={cn(th, "sticky left-0 bg-muted text-left")}>
                股票
              </th>
              {["除權息日", "持有股數", "每股現金", "每千股配股", "現金股利", "配股"].map((h) => (
                <th key={h} scope="col" className={th}>
                  {h}
                </th>
              ))}
              <th scope="col" className={th}>
                <span className="sr-only">操作</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {suggestions.slice(0, visible).map((s) => {
              const security = securityOf(s.code);
              const label = `${s.ex_date} ${security.name}`;
              return (
                <tr key={`${s.code}|${s.ex_date}`} className="hover:bg-muted/40">
                  <th scope="row" className={cn(td, "sticky left-0 bg-background text-left font-normal")}>
                    <SecurityCell code={s.code} name={security.name} etf={security.kind === "etf"} />
                  </th>
                  <td className={td}>{s.ex_date}</td>
                  <td className={td}>{formatNumber(s.shares, 0)}</td>
                  <td className={td}>{formatNumber(s.cashPerShare, 4)}</td>
                  <td className={td}>{formatNumber(s.stockPer1000, 2)}</td>
                  <td className={cn(td, "font-medium")}>{formatNumber(s.cash, 0)}</td>
                  <td className={cn(td, "font-medium")}>
                    {s.giftRecorded ? "已記錄" : formatNumber(s.stock_shares, 0)}
                  </td>
                  <td className={td}>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy || !isComplete(s)}
                      aria-label={`入帳 ${label}`}
                      onClick={() => void record([s], `已入帳 ${security.name} 的股利`)}
                    >
                      入帳
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      aria-label={`修改後入帳 ${label}`}
                      onClick={() => onEdit(s)}
                    >
                      修改
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      aria-label={`略過 ${label}`}
                      onClick={() =>
                        void record(
                          [{ ...s, cash: 0, stock_shares: 0 }],
                          "已略過，可以在股利紀錄中修改或刪除",
                        )
                      }
                    >
                      略過
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {suggestions.length > visible && (
        <Button variant="outline" className="self-center" onClick={() => setVisible((v) => v + 50)}>
          顯示更多（還有 {formatNumber(suggestions.length - visible, 0)} 筆）
        </Button>
      )}
    </TableSection>
  );
}

function Records({
  dividends,
  heldByDividend,
  securityOf,
  onAdd,
  onEdit,
  onDelete,
}: {
  dividends: readonly Dividend[];
  heldByDividend: ReadonlyMap<string, number>;
  securityOf: (code: string) => Security;
  onAdd: () => void;
  onEdit: (d: Dividend) => void;
  onDelete: (d: Dividend) => void;
}) {
  const [visible, setVisible] = useState(RECORDS_PAGE);
  const newestFirst = useMemo(
    () => [...dividends].sort((a, b) => (a.ex_date < b.ex_date ? 1 : a.ex_date > b.ex_date ? -1 : 0)),
    [dividends],
  );
  return (
    <TableSection
      id="dividends"
      title="股利紀錄"
      extra={
        <Button variant="outline" size="sm" onClick={onAdd}>
          <Plus aria-hidden />
          新增股利
        </Button>
      }
    >
      {dividends.length === 0 ? (
        <p className="rounded-md border px-4 py-8 text-center text-sm text-muted-foreground">
          還沒有股利紀錄。持有期間遇到除權息時，會自動列在「待確認股利」。
        </p>
      ) : (
        <div className={scroller}>
          <table className="tabular w-full min-w-max border-separate border-spacing-0 text-right text-sm">
            <caption className="sr-only">股利紀錄，新的在前</caption>
            <thead className="bg-muted/60">
              <tr>
                <th scope="col" className={cn(th, "sticky left-0 bg-muted text-left")}>
                  股票
                </th>
                {["除權息日", "持有股數", "現金股利", "配股"].map((h) => (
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
              {newestFirst.slice(0, visible).map((d) => {
                const security = securityOf(d.code);
                const label = `${d.ex_date} ${security.name} 股利`;
                const skipped = isSkipped(d);
                const changed = !skipped && heldByDividend.get(d.id) !== d.shares;
                return (
                  <tr key={d.id} className="hover:bg-muted/40">
                    <th scope="row" className={cn(td, "sticky left-0 bg-background text-left font-normal")}>
                      <SecurityCell code={d.code} name={security.name} etf={security.kind === "etf"} />
                    </th>
                    <td className={td}>{d.ex_date}</td>
                    <td className={td}>
                      {formatNumber(d.shares, 0)}
                      {changed && (
                        <span className="block text-xs text-destructive">
                          目前為 {formatNumber(heldByDividend.get(d.id) ?? 0, 0)} 股，請確認
                        </span>
                      )}
                    </td>
                    <td className={cn(td, "font-medium")}>{skipped ? EMPTY : formatNumber(d.cash, 0)}</td>
                    <td className={td}>{skipped ? EMPTY : formatNumber(d.stock_shares, 0)}</td>
                    <td
                      className={cn(td, "max-w-48 truncate text-left text-muted-foreground")}
                      title={d.note}
                    >
                      {skipped && <Badge variant="secondary">已略過</Badge>} {d.note}
                    </td>
                    <td className={td}>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`修改 ${label}`}
                        onClick={() => onEdit(d)}
                      >
                        <Pencil aria-hidden />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`刪除 ${label}`}
                        onClick={() => onDelete(d)}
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
      )}
      {newestFirst.length > visible && (
        <Button variant="outline" className="self-center" onClick={() => setVisible((v) => v + RECORDS_PAGE)}>
          顯示更多（還有 {formatNumber(newestFirst.length - visible, 0)} 筆）
        </Button>
      )}
    </TableSection>
  );
}
