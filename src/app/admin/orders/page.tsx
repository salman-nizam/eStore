import Link from "next/link";
import { redirect } from "next/navigation";
import { can } from "@/lib/permissions";
import { statusLabel, formatWhen, METHOD_LABEL } from "@/components/shop/OrderDetail";
import { requirePageUser } from "@/lib/auth/page-guard";
import { listOrdersAdmin } from "@/lib/checkout/service";
import { formatPKR } from "@/lib/format";

export const metadata = { title: "Orders" };
export const dynamic = "force-dynamic";

const STATUSES = ["PENDING", "CONFIRMED", "PROCESSING", "PACKED", "SHIPPED", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED", "RETURNED", "REFUNDED"];

export default async function AdminOrders({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const me = await requirePageUser(["OWNER", "STAFF"]);
  if (!can(me, "orders.view")) redirect("/admin");
  const { status } = await searchParams;
  const active = status && STATUSES.includes(status) ? status : undefined;
  const rows = await listOrdersAdmin(active);
  return (
    <main>
      <h1 className="mb-1 text-2xl font-bold">Orders</h1>
      <p className="mb-4 text-muted">Newest first.</p>
      <nav aria-label="Filter by status" className="mb-4 flex flex-wrap gap-2">
        {[undefined, ...STATUSES].map((s) => <Link key={s ?? "all"} href={s ? `/admin/orders?status=${s}` : "/admin/orders"} aria-current={s === active ? "page" : undefined} className={`inline-flex min-h-11 items-center rounded-lg border px-3 text-sm font-medium ${s === active ? "border-navy bg-navy text-white" : "border-line bg-white"}`}>{s ? statusLabel(s) : "All"}</Link>)}
      </nav>
      {rows.length === 0 ? <p className="rounded-xl border border-line bg-white p-6">No orders yet.</p> : (
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface"><tr><th className="p-3">Order</th><th className="p-3">Placed</th><th className="p-3">Customer</th><th className="p-3">Payment</th><th className="p-3">Status</th><th className="p-3 text-right">Total</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.orderNumber} className="border-t border-line">
                  <td className="p-3"><Link href={`/admin/orders/${r.orderNumber}`} className="font-semibold underline">{r.orderNumber}</Link></td>
                  <td className="p-3">{formatWhen(r.createdAt)}</td>
                  <td className="p-3">{r.customerName}<br /><span className="text-muted">{r.customerMobile}</span></td>
                  <td className="p-3">{METHOD_LABEL[r.paymentMethod]}<br /><span className="text-muted">{statusLabel(r.paymentStatus)}</span></td>
                  <td className="p-3">{statusLabel(r.status)}</td>
                  <td className="p-3 text-right">{formatPKR(r.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
