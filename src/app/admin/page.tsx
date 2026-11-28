import Link from "next/link";
import { redirect } from "next/navigation";
import { requirePageUser } from "@/lib/auth/page-guard";
import { formatPKR } from "@/lib/format";
import { can } from "@/lib/permissions";
import { lowStock, ordersByStatus, pendingActions, pkDate, salesSummary } from "@/lib/reports/service";
import { statusLabel } from "@/components/shop/OrderDetail";

export const dynamic = "force-dynamic";
export const metadata = { title: "Dashboard" };

const Card = ({ href, n, label, hint }: { href: string; n: number; label: string; hint?: string }) => (
  <Link href={href} className={`block rounded-xl border bg-white p-4 hover:border-navy ${n > 0 ? "border-amber" : "border-line"}`}>
    <p className="text-3xl font-bold">{n}</p><p className="font-semibold">{label}</p>{hint && <p className="text-sm text-muted">{hint}</p>}
  </Link>
);
const Stat = ({ label, value }: { label: string; value: string }) => (<div className="rounded-xl border border-line bg-white p-4"><p className="text-sm text-muted">{label}</p><p className="text-2xl font-bold">{value}</p></div>);

export default async function AdminHome() {
  const u = await requirePageUser(["OWNER", "STAFF"]);
  if (u.role !== "OWNER") { // staff see only what they were allowed
    if (can(u, "orders.view")) redirect("/admin/orders");
    if (can(u, "products.view")) redirect("/admin/products");
    if (can(u, "reviews.moderate")) redirect("/admin/reviews");
    return (
      <main className="rounded-xl border border-line bg-white p-6">
        <h1 className="mb-2 text-xl font-bold">Nothing to show yet</h1>
        <p className="text-muted">Your account has no admin permissions. Ask the store owner to give you access. <Link href="/account" className="underline">Go to my account</Link></p>
      </main>
    );
  }
  const today = pkDate(new Date()), week = pkDate(new Date(Date.now() - 6 * 86_400_000));
  const [p, t, w, by, low] = await Promise.all([pendingActions(), salesSummary(today, today), salesSummary(week, today), ordersByStatus(), lowStock(10)]);
  return (
    <main className="space-y-6">
      <h1 className="text-2xl font-bold">Dashboard</h1>
      <section aria-labelledby="todo">
        <h2 id="todo" className="mb-2 text-lg font-bold">Needs your attention</h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Card href="/admin/orders?status=PENDING" n={p.pending} label="New orders" hint="to confirm" />
          <Card href="/admin/orders?status=PENDING" n={p.bank} label="Bank payments" hint="to verify" />
          <Card href="/admin/returns?status=REQUESTED" n={p.returnsNew} label="Return requests" hint="to review" />
          <Card href="/admin/returns?status=APPROVED" n={p.returnsReceive} label="Returns on the way" hint="to receive" />
          <Card href="/admin/returns?status=RECEIVED" n={p.refundsDue} label="Refunds due" hint="to pay and record" />
        </div>
      </section>
      <section aria-labelledby="sales">
        <div className="mb-2 flex items-center justify-between"><h2 id="sales" className="text-lg font-bold">Sales</h2><Link href="/admin/reports" className="font-semibold underline">Full reports and CSV</Link></div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Today: orders" value={String(t.orders)} />
          <Stat label="Today: order value" value={formatPKR(t.value)} />
          <Stat label="Last 7 days: orders" value={String(w.orders)} />
          <Stat label="Last 7 days: order value" value={formatPKR(w.value)} />
        </div>
        <p className="mt-1 text-sm text-muted">Cancelled orders are not counted. Dates use Pakistan time.</p>
      </section>
      <div className="grid gap-6 md:grid-cols-2">
        <section aria-labelledby="st" className="rounded-xl border border-line bg-white p-4">
          <h2 id="st" className="mb-2 text-lg font-bold">Orders by status</h2>
          {by.length === 0 ? <p className="text-muted">No orders yet.</p> : <ul className="space-y-1">{by.map((r) => (<li key={r.status} className="flex justify-between"><Link href={`/admin/orders?status=${r.status}`} className="underline">{statusLabel(r.status as never)}</Link><b>{r.n}</b></li>))}</ul>}
        </section>
        <section aria-labelledby="ls" className="rounded-xl border border-line bg-white p-4">
          <h2 id="ls" className="mb-2 text-lg font-bold">Low stock</h2>
          {low.length === 0 ? <p className="text-muted">Nothing is running low.</p> : <ul className="space-y-1">{low.map((r) => (<li key={r.sku} className="flex justify-between gap-2"><span>{r.product} <span className="text-muted">({r.label}, {r.sku})</span></span><b className={r.stock === 0 ? "text-danger" : ""}>{r.stock === 0 ? "Out" : r.stock}</b></li>))}</ul>}
          <p className="mt-2 text-sm text-muted">Shown when stock is at or below the variant&apos;s reorder level (or 5 if none is set).</p>
        </section>
      </div>
    </main>
  );
}
