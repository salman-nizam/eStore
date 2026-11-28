"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import ReceiptUpload from "./ReceiptUpload";
import { ACTION_LABEL, type OrderStatus } from "@/lib/orders/transitions";

type Props = {
  orderNumber: string;
  actions: OrderStatus[];                // already filtered by status rules and the person's permissions
  canVerify: boolean;
  bankPending: boolean;
  blockedNote: string | null;
  couriers?: string[];
};
const input = "min-h-11 w-full rounded-lg border border-line px-3";

export default function OrderActions({ orderNumber, actions, canVerify, bankPending, blockedNote, couriers = [] }: Props) {
  const router = useRouter();
  const [choice, setChoice] = useState<OrderStatus | null>(null);
  const [f, setF] = useState({ note: "", courier: "", trackingNumber: "", restock: true, bankReference: "", receipt: "" });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function send(url: string, body: unknown, okText: string) {
    setBusy(true); setMsg(null); setErrs({});
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.ok) { setMsg({ ok: true, text: okText }); setChoice(null); setF((x) => ({ ...x, note: "", bankReference: "", receipt: "" })); router.refresh(); }
    else { setErrs(data.fields ?? {}); setMsg({ ok: false, text: data.error ?? "Could not save" }); }
  }
  const move = () => choice && send(`/api/admin/orders/${orderNumber}/status`, { to: choice, note: f.note || null, courier: f.courier || null, trackingNumber: f.trackingNumber || null, restock: choice === "RETURNED" ? f.restock : undefined }, "Order updated");
  const review = (approve: boolean) => send(`/api/admin/orders/${orderNumber}/payment`, { approve, bankReference: f.bankReference || null, note: f.note || null, receipt: f.receipt || null }, approve ? "Payment marked as received" : "Payment rejected");

  return (
    <section aria-label="Process this order" className="mb-4 space-y-4 rounded-xl border border-line bg-white p-4">
      <h2 className="text-lg font-bold">Process this order</h2>
      {msg && <p role="alert" className={msg.ok ? "text-success" : "text-danger"}>{msg.text}</p>}

      {bankPending && canVerify && (
        <div className="space-y-2 rounded-lg bg-surface p-3">
          <p className="font-semibold">Bank transfer: check your bank account for this amount, then:</p>
          <label htmlFor="bref" className="block text-sm font-medium">Bank reference or transaction ID <span className="text-danger">*</span></label>
          <input id="bref" className={input} value={f.bankReference} onChange={(e) => setF({ ...f, bankReference: e.target.value })} />
          {errs.bankReference && <p className="text-sm text-danger">{errs.bankReference}</p>}
          <ReceiptUpload id="pay-receipt" label="Payment receipt (photo or screenshot, optional)" value={f.receipt} onChange={(v) => setF({ ...f, receipt: v })} error={errs.receipt} />
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => review(true)} className="min-h-11 rounded-lg bg-success px-4 font-semibold text-white disabled:opacity-60">Payment received</button>
            <button type="button" disabled={busy} onClick={() => review(false)} className="min-h-11 rounded-lg border border-danger px-4 font-semibold text-danger disabled:opacity-60">Reject payment</button>
          </div>
        </div>
      )}
      {bankPending && !canVerify && <p className="rounded-lg bg-surface p-3 text-sm">Waiting for someone with permission to verify the bank payment.</p>}
      {blockedNote && <p className="rounded-lg bg-surface p-3 text-sm">{blockedNote}</p>}

      {actions.length === 0 ? <p className="text-muted">No further actions are available to you for this order.</p> : (
        <>
          <div className="flex flex-wrap gap-2">
            {actions.map((a) => (
              <button key={a} type="button" aria-pressed={choice === a} onClick={() => { setChoice(choice === a ? null : a); setMsg(null); setErrs({}); }} className={`min-h-11 rounded-lg border px-4 font-semibold ${a === "CANCELLED" ? "border-danger text-danger" : "border-navy"} ${choice === a ? "bg-navy text-white" : "bg-white"}`}>{ACTION_LABEL[a]}</button>
            ))}
          </div>
          {choice && (
            <div className="space-y-3 rounded-lg border border-line p-3">
              <p className="font-semibold">{ACTION_LABEL[choice]}</p>
              {choice === "SHIPPED" && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <datalist id="couriers">{couriers.map((c) => <option key={c} value={c} />)}</datalist>
                  <div><label htmlFor="courier" className="block text-sm font-medium">Courier <span className="text-danger">*</span></label><input id="courier" list="couriers" className={input} value={f.courier} placeholder="e.g. TCS, Leopards" onChange={(e) => setF({ ...f, courier: e.target.value })} />{errs.courier && <p className="text-sm text-danger">{errs.courier}</p>}</div>
                  <div><label htmlFor="trk" className="block text-sm font-medium">Tracking number <span className="text-danger">*</span></label><input id="trk" className={input} value={f.trackingNumber} onChange={(e) => setF({ ...f, trackingNumber: e.target.value })} />{errs.trackingNumber && <p className="text-sm text-danger">{errs.trackingNumber}</p>}</div>
                </div>
              )}
              {choice === "RETURNED" && <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-5" checked={f.restock} onChange={(e) => setF({ ...f, restock: e.target.checked })} /> Put the items back in stock</label>}
              {choice === "CANCELLED" && <p className="text-sm text-muted">Items go back in stock.</p>}
              {choice === "REFUNDED" && <p className="text-sm text-muted">Record this after you have actually sent the money back. It does not send any money.</p>}
              <div><label htmlFor="note" className="block text-sm font-medium">Note (optional, shown in the history)</label><input id="note" maxLength={300} className={input} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></div>
              <button type="button" disabled={busy} onClick={move} className="min-h-11 rounded-lg bg-amber px-5 font-semibold text-navy disabled:opacity-60">{busy ? "Saving…" : `Confirm: ${ACTION_LABEL[choice]}`}</button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
