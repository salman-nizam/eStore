"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatPKR } from "@/lib/format";
import { RETURN_REASONS, reasonKeys } from "@/lib/returns/options";

type Item = { id: string; name: string; label: string; unitPrice: number; ordered: number; available: number };
const input = "min-h-11 w-full rounded-lg border border-line px-3";

export default function ReturnRequestForm({ orderNumber, keyParam, items, staff }: { orderNumber: string; keyParam: string | null; items: Item[]; staff: boolean }) {
  const router = useRouter();
  const [qty, setQty] = useState<Record<string, number>>({});
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const usable = items.filter((i) => i.available > 0);
  if (usable.length === 0) return null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setMsg(null); setErrs({});
    const body = { items: usable.map((i) => ({ orderItemId: i.id, quantity: qty[i.id] ?? 0 })).filter((i) => i.quantity > 0), reason, details: details || null, ...(staff ? {} : { key: keyParam }) };
    const res = await fetch(staff ? `/api/admin/orders/${orderNumber}/returns` : `/api/orders/${orderNumber}/returns`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.ok) { setQty({}); setReason(""); setDetails(""); router.refresh(); return; }
    setErrs(data.fields ?? {}); setMsg(data.error ?? "Could not send the request");
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-3 rounded-xl border border-line bg-white p-4">
      <h2 className="text-lg font-bold">{staff ? "Start a return for the customer" : "Request a return"}</h2>
      {msg && <p role="alert" className="text-danger">{msg}</p>}
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-medium">How many of each item are coming back?</legend>
        {usable.map((i) => (
          <div key={i.id} className="flex items-center justify-between gap-3">
            <label htmlFor={`rq-${i.id}`} className="text-sm">{i.name} <span className="text-muted">({i.label}) · {formatPKR(i.unitPrice)} each · up to {i.available}</span></label>
            <select id={`rq-${i.id}`} className="min-h-11 rounded-lg border border-line px-2" value={qty[i.id] ?? 0} onChange={(e) => setQty({ ...qty, [i.id]: Number(e.target.value) })}>
              {Array.from({ length: i.available + 1 }, (_, n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
        ))}
      </fieldset>
      <div>
        <label htmlFor="rq-reason" className="mb-1 block text-sm font-medium">Reason <span className="text-danger">*</span></label>
        <select id="rq-reason" className={input} value={reason} onChange={(e) => { setReason(e.target.value); setErrs({}); }}>
          <option value="">Choose…</option>{reasonKeys.map((k) => <option key={k} value={k}>{RETURN_REASONS[k]}</option>)}
        </select>
        {errs.reason && <p className="mt-1 text-sm text-danger">{errs.reason}</p>}
      </div>
      <div><label htmlFor="rq-details" className="mb-1 block text-sm font-medium">Details (optional)</label><textarea id="rq-details" rows={3} maxLength={500} className="w-full rounded-lg border border-line p-3" value={details} onChange={(e) => setDetails(e.target.value)} /></div>
      <button disabled={busy} className="min-h-11 rounded-lg bg-amber px-5 font-semibold text-navy disabled:opacity-60">{busy ? "Sending…" : staff ? "Create return request" : "Send return request"}</button>
    </form>
  );
}
