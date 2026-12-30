import { formatNumber, formatPercent } from "@/lib/format";
import type { Distribution, DistributionYear } from "@/lib/etf";

const RECENT = 12;
const th =
  "border-b px-3 py-2 text-right font-medium whitespace-nowrap text-muted-foreground first:text-left";
const td = "border-b px-3 py-2 text-right whitespace-nowrap first:text-left";

function Table({ caption, head, rows }: { caption: string; head: string[]; rows: string[][] }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <h3 className="text-sm font-medium">{caption}</h3>
      <div className="relative overflow-x-auto rounded-md border">
        <table className="tabular w-full text-sm" aria-label={caption}>
          <thead className="bg-muted/60">
            <tr>
              {head.map((h) => (
                <th key={h} scope="col" className={th}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r[0]}>
                {r.map((v, i) => (
                  <td key={i} className={td}>
                    {v}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** 年度合計（還原分割）與最近幾次配息（實際金額）。 */
export function DistributionTables({
  years,
  recent,
}: {
  years: readonly DistributionYear[];
  recent: readonly Distribution[];
}) {
  if (recent.length === 0) return <p className="text-sm text-muted-foreground">2016 年以來沒有配息紀錄。</p>;
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <Table
        caption="年度合計"
        head={["除息年度", "每股配息（元）", "次數"]}
        rows={years.map((y) => [String(y.year), formatNumber(y.cash, 3), String(y.payments)])}
      />
      <Table
        caption={recent.length > RECENT ? `最近 ${RECENT} 次` : "歷次配息"}
        head={["除息日", "每股配息（元）", "單次殖利率"]}
        rows={recent
          .slice(0, RECENT)
          .map((d) => [
            d.date,
            formatNumber(d.cash, 3),
            formatPercent(d.prevClose ? (d.cash / d.prevClose) * 100 : null),
          ])}
      />
    </div>
  );
}
