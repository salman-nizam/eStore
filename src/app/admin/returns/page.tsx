import Link from "next/link";
import { redirect } from "next/navigation";
import { formatWhen } from "@/components/shop/OrderDetail";
import { requirePageUser } from "@/lib/auth/page-guard";
import { can } from "@/lib/permissions";
import { RETURN_REASONS, RETURN_STATUS_LABEL, returnCode, type ReturnReason, type ReturnStatus } from "@/lib/returns/options";
import { listReturnsAdmin } from "@/lib/returns/service";

export const metadata = { title: "Returns" };
export const dynamic = "force-dynamic";

const STATUSES = Object.keys(RETURN_STATUS_LABEL) as ReturnStatus[];

export default async function AdminReturns({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const me = await requirePageUser(["OWNER", "STAFF"]);
  if (!can(me, "orders.view")) redirect("/admin");
  const { status } = await searchParams;
  const active = status && (STATUSES as string[]).includes(status) ? status : undefined;
  const rows = await listReturnsAdmin(active);
  return (
    <main>
      <h1 className="mb-1 text-2xl font-bold">Returns</h1>
      <p className="mb-4 text-muted">Open a return to review it, record the parcel and record the refund.</p>
      <nav aria-label="Filter by status" className="mb-4 flex flex-wrap gap-2">
        {[undefined, ...STATUSES].map((s) => <Link key={s ?? "all"} href={s ? `/admin/returns?status=${s}` : "/admin/returns"} aria-current={s === active ? "page" : undefined} className={`inline-flex min-h-11 items-center rounded-lg border px-3 text-sm font-medium ${s === active ? "border-navy bg-navy text-white" : "border-line bg-white"}`}>{s ? RETURN_STATUS_LABEL[s].split(":")[0] : "All"}</Link>)}
      </nav>
      {rows.length === 0 ? <p className="rounded-xl border border-line bg-white p-6">No returns.</p> : (
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface"><tr><th className="p-3">Return</th><th className="p-3">Asked</th><th className="p-3">Order</th><th className="p-3">Customer</th><th className="p-3">Reason</th><th className="p-3">Status</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-line">
                  <td className="p-3 font-semibold">{returnCode(r.number)}</td><td className="p-3">{formatWhen(r.createdAt)}</td>
                  <td className="p-3"><Link href={`/admin/orders/${r.orderNumber}`} className="underline">{r.orderNumber}</Link></td>
                  <td className="p-3">{r.customerName}</td><td className="p-3">{RETURN_REASONS[r.reason as ReturnReason] ?? r.reason}</td>
                  <td className="p-3">{RETURN_STATUS_LABEL[r.status as ReturnStatus]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
