import Link from "next/link";
import { statusLabel, formatWhen, METHOD_LABEL } from "@/components/shop/OrderDetail";
import { requirePageUser } from "@/lib/auth/page-guard";
import { listOrdersForUser } from "@/lib/checkout/service";
import { formatPKR } from "@/lib/format";

export const metadata = { title: "My orders" };
export const dynamic = "force-dynamic";

export default async function MyOrders() {
  const u = await requirePageUser(["CUSTOMER"]);
  const rows = await listOrdersForUser(u.id);
  return (
    <main>
      <h1 className="mb-4 text-2xl font-bold">My orders</h1>
      {rows.length === 0 ? <p className="rounded-xl border border-line bg-white p-6">No orders yet. <Link href="/" className="font-semibold underline">Start shopping</Link></p> : (
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.orderNumber} className="rounded-xl border border-line bg-white p-4">
              <Link href={`/order/${r.orderNumber}`} className="font-semibold underline">{r.orderNumber}</Link>
              <span className="ml-3 text-sm text-muted">{formatWhen(r.createdAt)}</span>
              <div className="text-sm">{statusLabel(r.status)} · {METHOD_LABEL[r.paymentMethod]} ({statusLabel(r.paymentStatus)}) · <b>{formatPKR(r.total)}</b></div>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
