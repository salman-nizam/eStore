import { requirePageUser } from "@/lib/auth/page-guard";
import { formatPKR } from "@/lib/format";
import { dailySales, normalizeRange, salesSummary, topProducts } from "@/lib/reports/service";

export const dynamic = "force-dynamic";
export const metadata = { title: "Reports" };

const Stat = ({ label, value, hint }: { label: string; value: string; hint?: string }) => (<div className="rounded-xl border border-line bg-white p-4"><p className="text-sm text-muted">{label}</p><p className="text-2xl font-bold">{value}</p>{hint && <p className="text-xs text-muted">{hint}</p>}</div>);

export default async function Reports({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  await requirePageUser(["OWNER"]);
  const sp = await searchParams;
  const { from, to } = normalizeRange(sp.from, sp.to);
  const [s, days, top] = await Promise.all([salesSummary(from, to), dailySales(from, to), topProducts(from, to)]);
  const max = Math.max(1, ...days.map((d) => d.value));
  return (
    <main className="space-y-6">
      <h1 className="text-2xl font-bold">Reports</h1>
      <form method="get" className="flex flex-wrap items-end gap-3 rounded-xl border border-line bg-white p-4">
        <div><label htmlFor="from" className="block text-sm font-medium">From</label><input id="from" name="from" type="date" defaultValue={from} className="min-h-11 rounded-lg border border-line px-3" /></div>
        <div><label htmlFor="to" className="block text-sm font-medium">To (included)</label><input id="to" name="to" type="date" defaultValue={to} className="min-h-11 rounded-lg border border-line px-3" /></div>
        <button className="min-h-11 rounded-lg bg-navy px-5 font-semibold text-white">Show</button>
        <a href={`/api/admin/reports/orders?from=${from}&to=${to}`} className="inline-flex min-h-11 items-center rounded-lg border border-navy px-5 font-semibold">Download orders (CSV)</a>
      </form>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Orders" value={String(s.orders)} hint={`${s.cancelled} cancelled (not counted)`} />
        <Stat label="Order value" value={formatPKR(s.value)} hint="After discounts, including delivery" />
        <Stat label="Average order" value={formatPKR(s.avg)} />
        <Stat label="Discounts given" value={formatPKR(s.discounts)} />
        <Stat label="Money collected" value={formatPKR(s.collected)} hint="Orders marked paid" />
        <Stat label="Refunds paid" value={formatPKR(s.refunded)} hint="Recorded in this period" />
        <Stat label="Net collected" value={formatPKR(s.net)} />
        <Stat label="Return requests" value={String(s.returns)} />
      </div>
      <section aria-labelledby="daily" className="rounded-xl border border-line bg-white p-4">
        <h2 id="daily" className="mb-2 text-lg font-bold">Order value per day</h2>
        <div className="flex h-40 items-end gap-px" role="img" aria-label={`Daily order value from ${from} to ${to}`}>
          {days.map((d) => (<div key={d.day} title={`${d.day}: ${d.orders} orders, ${formatPKR(d.value)}`} className="min-w-px flex-1 rounded-t bg-amber" style={{ height: `${Math.max(d.value ? 4 : 0, Math.round((d.value / max) * 100))}%` }} />))}
        </div>
        <div className="mt-1 flex justify-between text-xs text-muted"><span>{from}</span><span>Tallest day: {formatPKR(max === 1 ? 0 : max)}</span><span>{to}</span></div>
        <details className="mt-3"><summary className="cursor-pointer font-semibold">Show as a table</summary>
          <table className="mt-2 w-full text-sm"><thead><tr className="text-left"><th className="py-1">Day</th><th>Orders</th><th>Value</th></tr></thead><tbody>{days.filter((d) => d.orders > 0).map((d) => (<tr key={d.day} className="border-t border-line"><td className="py-1">{d.day}</td><td>{d.orders}</td><td>{formatPKR(d.value)}</td></tr>))}</tbody></table>
        </details>
      </section>
      <section aria-labelledby="top" className="rounded-xl border border-line bg-white p-4">
        <h2 id="top" className="mb-2 text-lg font-bold">Best sellers</h2>
        {top.length === 0 ? <p className="text-muted">No sales in this period.</p> : (
          <table className="w-full text-sm"><thead><tr className="text-left"><th className="py-1">Product</th><th>Units</th><th>Revenue</th></tr></thead><tbody>{top.map((t) => (<tr key={t.name} className="border-t border-line"><td className="py-1">{t.name}</td><td>{t.units}</td><td>{formatPKR(t.revenue)}</td></tr>))}</tbody></table>
        )}
      </section>
    </main>
  );
}
