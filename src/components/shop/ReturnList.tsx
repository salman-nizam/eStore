import { formatPKR } from "@/lib/format";
import { REFUND_WORKING_DAYS, addWorkingDays, RETURN_REASONS, RETURN_STATUS_LABEL, returnCode, type ReturnReason, type ReturnStatus } from "@/lib/returns/options";
import type { returnsForOrder } from "@/lib/returns/service";

type R = Awaited<ReturnType<typeof returnsForOrder>>[number];
const when = (d: Date) => new Date(d).toLocaleString("en-PK", { dateStyle: "medium", timeStyle: "short" });

/** Read-only list of an order's return requests, shared by the customer and admin pages. `renderActions` adds buttons per request. */
export default function ReturnList({ returns, renderActions, receipts = false }: { returns: R[]; renderActions?: (r: R) => React.ReactNode; receipts?: boolean }) {
  if (!returns.length) return null;
  return (
    <section aria-label="Returns" className="space-y-3">
      <h2 className="text-lg font-bold">Returns</h2>
      {returns.map((r) => (
        <div key={r.id} className="space-y-2 rounded-xl border border-line bg-white p-4">
          <div className="flex flex-wrap justify-between gap-2"><b>{returnCode(r.number)}</b><span className="rounded bg-surface px-2 py-0.5 text-sm">{RETURN_STATUS_LABEL[r.status as ReturnStatus]}</span></div>
          <p className="text-sm text-muted">Asked {when(r.createdAt)}{r.initiatedBy === "STAFF" ? " (started by the store)" : ""} · {RETURN_REASONS[r.reason as ReturnReason] ?? r.reason}</p>
          <ul className="text-sm">{r.items.map((i, k) => <li key={k}>{i.name} ({i.label}) × {i.qty} · {formatPKR(i.qty * i.unitPrice)}</li>)}</ul>
          {r.details && <p className="text-sm"><i>&ldquo;{r.details}&rdquo;</i></p>}
          {r.staffNote && <p className="text-sm"><b>Store note:</b> {r.staffNote}</p>}
          {r.status === "RECEIVED" && r.receivedAt && <p className="text-sm"><b>Refund due by {addWorkingDays(r.receivedAt, REFUND_WORKING_DAYS).toLocaleDateString("en-PK", { dateStyle: "medium" })}</b> ({REFUND_WORKING_DAYS} working days after the items were received and verified).</p>}
          {r.status === "REFUNDED" && <p className="text-sm"><b>Refunded {formatPKR(r.refundAmount ?? 0)}</b> by {r.refundMethod}{r.refundReference ? ` (ref ${r.refundReference})` : ""} on {r.refundedAt ? when(r.refundedAt) : ""}{receipts && r.refundReceiptFile && <> · <a href={`/api/receipts/${r.refundReceiptFile}`} target="_blank" rel="noopener" className="font-semibold underline">View refund receipt</a></>}</p>}
          {renderActions?.(r)}
        </div>
      ))}
    </section>
  );
}
