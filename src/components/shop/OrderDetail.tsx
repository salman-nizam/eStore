import { formatPKR } from "@/lib/format";
import type { getOrderFor } from "@/lib/checkout/service";

type Found = NonNullable<Awaited<ReturnType<typeof getOrderFor>>>;
export const METHOD_LABEL: Record<string, string> = { COD: "Cash on delivery", BANK_TRANSFER: "Bank transfer", CARD: "Card", JAZZCASH: "JazzCash", EASYPAISA: "Easypaisa" };
const label = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, " ");
const when = (d: Date) => new Date(d).toLocaleString("en-PK", { dateStyle: "medium", timeStyle: "short" });

/** Read-only order summary shared by the customer page and the admin page. */
export default function OrderDetail({ data, receipts = false }: { data: Found; receipts?: boolean }) {
  const { order: o, items, history, shipments, payments } = data;
  return (
    <div className="grid gap-6 md:grid-cols-[1fr_20rem]">
      <section className="space-y-3">
        <div className="rounded-xl border border-line bg-white p-4">
          <h2 className="mb-2 text-lg font-bold">Items</h2>
          <ul className="divide-y divide-line">
            {items.map((i) => (
              <li key={i.id} className="flex justify-between gap-3 py-2">
                <span>{i.productName} <span className="text-muted">({i.variantLabel}) · {i.sku} × {i.quantity}</span></span>
                <span className="shrink-0">{formatPKR(i.lineTotal)}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-xl border border-line bg-white p-4">
          <h2 className="mb-2 text-lg font-bold">Status history</h2>
          <ol className="space-y-1 text-sm">{history.map((h) => (<li key={h.id}>{when(h.createdAt)} · {h.note?.startsWith("Return RT-") ? <b>{h.note}</b> : <><b>{label(h.toStatus)}</b>{h.note ? ` · ${h.note}` : ""}</>}</li>))}</ol>
        </div>
      </section>
      <aside className="h-fit space-y-4 rounded-xl border border-line bg-white p-4">
        <dl className="space-y-1">
          <div className="flex justify-between"><dt>Subtotal</dt><dd>{formatPKR(o.subtotal)}</dd></div>
          {o.discountTotal > 0 && <div className="flex justify-between"><dt>Discount</dt><dd>- {formatPKR(o.discountTotal)}</dd></div>}
          <div className="flex justify-between"><dt>Delivery</dt><dd>{o.shippingTotal === 0 ? "Free" : formatPKR(o.shippingTotal)}</dd></div>
          <div className="flex justify-between text-lg font-bold"><dt>Total</dt><dd>{formatPKR(o.total)}</dd></div>
        </dl>
        <div className="text-sm"><b>Payment</b><br />{METHOD_LABEL[o.paymentMethod]} · {label(o.paymentStatus)}{payments[0]?.bankReference && <><br />Bank reference: {payments[0].bankReference}</>}{receipts && payments[0]?.receiptFile && <><br /><a href={`/api/receipts/${payments[0].receiptFile}`} target="_blank" rel="noopener" className="font-semibold underline">View payment receipt</a></>}</div>
        {shipments.length > 0 && <div className="text-sm"><b>Shipment</b>{shipments.map((s) => <p key={s.id}>{s.courier} · tracking {s.trackingNumber}{s.deliveredAt ? ` · delivered ${when(s.deliveredAt)}` : s.dispatchedAt ? ` · sent ${when(s.dispatchedAt)}` : ""}</p>)}</div>}
        <div className="text-sm"><b>Deliver to</b><br />{o.customerName} · {o.customerMobile}{o.customerEmail && <><br />{o.customerEmail}</>}<br />{o.shipAddress}, {o.shipArea}, {o.shipCity}, {o.shipProvince}{o.shipPostalCode ? ` ${o.shipPostalCode}` : ""}{o.deliveryNotes && <><br /><i>{o.deliveryNotes}</i></>}</div>
      </aside>
    </div>
  );
}
export { label as statusLabel, when as formatWhen };
