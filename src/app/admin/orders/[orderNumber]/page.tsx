import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import OrderActions from "@/components/admin/OrderActions";
import OrderDetail, { statusLabel } from "@/components/shop/OrderDetail";
import { requirePageUser } from "@/lib/auth/page-guard";
import { getOrderFor } from "@/lib/checkout/service";
import { nextFor, permissionFor, type OrderStatus } from "@/lib/orders/transitions";
import { can } from "@/lib/permissions";
import { getShippingConfig } from "@/lib/store-config";
import ReturnActions from "@/components/admin/ReturnActions";
import ReturnList from "@/components/shop/ReturnList";
import ReturnRequestForm from "@/components/shop/ReturnRequestForm";
import { returnOptions, returnsForOrder } from "@/lib/returns/service";

export const metadata = { title: "Order" };
export const dynamic = "force-dynamic";

export default async function AdminOrder({ params }: { params: Promise<{ orderNumber: string }> }) {
  const me = await requirePageUser(["OWNER", "STAFF"]);
  if (!can(me, "orders.view")) redirect("/admin");
  const data = await getOrderFor((await params).orderNumber, "admin");
  if (!data) notFound();
  const o = data.order;
  const [returns, opts] = await Promise.all([returnsForOrder(o.id), returnOptions(o.id)]);
  const refunded = returns.filter((r) => r.status === "REFUNDED").reduce((a, r) => a + (r.refundAmount ?? 0), 0);
  const all = nextFor({ status: o.status as OrderStatus, paymentStatus: o.paymentStatus });
  const actions = all.filter((to) => can(me, permissionFor(to)));
  const unpaidBank = o.paymentMethod === "BANK_TRANSFER" && o.paymentStatus !== "PAID" && o.status !== "CANCELLED";
  const blocked = unpaidBank && o.paymentStatus === "PENDING" && ["CONFIRMED"].includes(o.status);
  return (
    <main>
      <Link href="/admin/orders" className="text-sm underline">← All orders</Link>
      <h1 className="mb-1 text-2xl font-bold">Order {o.orderNumber}</h1>
      <p className="mb-4 text-muted">Status: <b>{statusLabel(o.status)}</b></p>
      <OrderActions
        orderNumber={o.orderNumber}
        actions={actions}
        canVerify={can(me, "payments.verify")}
        bankPending={o.paymentMethod === "BANK_TRANSFER" && o.paymentStatus === "PENDING" && o.status !== "CANCELLED"}
        couriers={(await getShippingConfig()).couriers}
        blockedNote={blocked ? "Processing and shipping stay locked until the bank payment is verified." : null}
      />
      <OrderDetail data={data} receipts />
      {(returns.length > 0 || (opts?.delivered && can(me, "returns.review"))) && (
        <div className="mt-6 space-y-4">
          <ReturnList returns={returns} receipts renderActions={(r) => <ReturnActions id={r.id} status={r.status} itemsValue={r.itemsValue} maxRefund={o.total - refunded} canReview={can(me, "returns.review")} canRefund={can(me, "refunds.record")} />} />
          {opts?.delivered && can(me, "returns.review") && <ReturnRequestForm orderNumber={o.orderNumber} keyParam={null} items={opts.items} staff />}
        </div>
      )}
    </main>
  );
}
