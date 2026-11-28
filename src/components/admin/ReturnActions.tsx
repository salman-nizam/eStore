"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import ReceiptUpload from "./ReceiptUpload";
import { formatPKR } from "@/lib/format";

const input = "min-h-11 w-full rounded-lg border border-line px-3";

export default function ReturnActions({ id, status, itemsValue, maxRefund, canReview, canRefund }: { id: string; status: string; itemsValue: number; maxRefund: number; canReview: boolean; canRefund: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<string | null>(null);
  const [f, setF] = useState({ note: "", restock: true, amount: String(Math.min(itemsValue, maxRefund)), method: "", reference: "", receipt: "" });
  const [msg, setMsg] = useState<string | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function send(body: Record<string, unknown>) {
    setBusy(true); setMsg(null); setErrs({});
    const res = await fetch(`/api/admin/returns/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.ok) { setMode(null); router.refresh(); } else { setErrs(data.fields ?? {}); setMsg(data.error ?? "Could not save"); }
  }
  const btn = (key: string, label: string, danger = false) => (
    <button key={key} type="button" aria-pressed={mode === key} onClick={() => { setMode(mode === key ? null : key); setMsg(null); setErrs({}); }} className={`min-h-11 rounded-lg border px-4 font-semibold ${danger ? "border-danger text-danger" : "border-navy"} ${mode === key ? "bg-navy text-white" : "bg-white"}`}>{label}</button>
  );
  const noteField = (required: boolean) => (<div><label className="block text-sm font-medium" htmlFor={`n-${id}`}>Note{required ? <span className="text-danger"> *</span> : " (optional)"}</label><input id={`n-${id}`} maxLength={300} className={input} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />{errs.note && <p className="text-sm text-danger">{errs.note}</p>}</div>);

  const review = status === "REQUESTED" && canReview, receive = status === "APPROVED" && canReview, received = status === "RECEIVED";
  if (!review && !receive && !(received && (canReview || canRefund))) return null;
  return (
    <div className="space-y-3 border-t border-line pt-3">
      {msg && <p role="alert" className="text-danger">{msg}</p>}
      <div className="flex flex-wrap gap-2">
        {review && <>{btn("approve", "Approve")}{btn("reject", "Reject", true)}</>}
        {receive && btn("receive", "Items received")}
        {received && canRefund && btn("refund", "Record refund")}
        {received && canReview && btn("close", "Close without refund", true)}
      </div>
      {mode === "approve" && <>{noteField(false)}<button disabled={busy} onClick={() => send({ action: "approve", note: f.note || null })} className="min-h-11 rounded-lg bg-amber px-5 font-semibold text-navy disabled:opacity-60">Confirm approval</button></>}
      {mode === "reject" && <>{noteField(true)}<button disabled={busy} onClick={() => send({ action: "reject", note: f.note || null })} className="min-h-11 rounded-lg bg-danger px-5 font-semibold text-white disabled:opacity-60">Confirm rejection</button></>}
      {mode === "receive" && <>
        <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-5" checked={f.restock} onChange={(e) => setF({ ...f, restock: e.target.checked })} /> Items are fine to sell again: put them back in stock</label>
        {noteField(false)}
        <button disabled={busy} onClick={() => send({ action: "receive", restock: f.restock, note: f.note || null })} className="min-h-11 rounded-lg bg-amber px-5 font-semibold text-navy disabled:opacity-60">Confirm: items received</button></>}
      {mode === "close" && <>{noteField(true)}<button disabled={busy} onClick={() => send({ action: "close", note: f.note || null })} className="min-h-11 rounded-lg bg-danger px-5 font-semibold text-white disabled:opacity-60">Close without refund</button></>}
      {mode === "refund" && (
        <div className="space-y-3">
          <p className="text-sm text-muted">Returned items are worth {formatPKR(itemsValue)}. You can refund up to {formatPKR(maxRefund)} on this order. Pay the customer first, then record it here. This does not send money.</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <div><label className="block text-sm font-medium" htmlFor={`a-${id}`}>Amount (Rs.) <span className="text-danger">*</span></label><input id={`a-${id}`} inputMode="numeric" className={input} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />{errs.amount && <p className="text-sm text-danger">{errs.amount}</p>}</div>
            <div><label className="block text-sm font-medium" htmlFor={`m-${id}`}>Paid by <span className="text-danger">*</span></label><input id={`m-${id}`} placeholder="Bank transfer, JazzCash…" className={input} value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })} />{errs.method && <p className="text-sm text-danger">{errs.method}</p>}</div>
            <div><label className="block text-sm font-medium" htmlFor={`r-${id}`}>Reference (optional)</label><input id={`r-${id}`} className={input} value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></div>
          </div>
          <ReceiptUpload id={`rcp-${id}`} label="Refund receipt (photo or screenshot of the transfer, optional)" value={f.receipt} onChange={(v) => setF({ ...f, receipt: v })} error={errs.receipt} />
          {noteField(false)}
          <button disabled={busy} onClick={() => send({ action: "refund", amount: f.amount.trim() === "" ? NaN : Number(f.amount), method: f.method, reference: f.reference || null, receipt: f.receipt || null, note: f.note || null })} className="min-h-11 rounded-lg bg-amber px-5 font-semibold text-navy disabled:opacity-60">Confirm: refund paid</button>
        </div>
      )}
    </div>
  );
}
