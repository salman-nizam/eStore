"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export default function CancelOrderButton({ orderNumber, keyParam }: { orderNumber: string; keyParam: string | null }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function cancel() {
    setBusy(true); setMsg(null);
    const res = await fetch(`/api/orders/${orderNumber}/cancel`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: keyParam }) });
    setBusy(false);
    if (res.ok) router.refresh();
    else setMsg((await res.json().catch(() => ({}))).error ?? "Could not cancel the order");
  }
  return (
    <div className="space-y-2">
      {msg && <p role="alert" className="text-danger">{msg}</p>}
      {!confirming
        ? <button type="button" onClick={() => setConfirming(true)} className="min-h-11 rounded-lg border border-danger px-4 font-semibold text-danger">Cancel this order</button>
        : <div className="flex flex-wrap items-center gap-2"><span>Cancel this order?</span>
            <button type="button" disabled={busy} onClick={cancel} className="min-h-11 rounded-lg bg-danger px-4 font-semibold text-white disabled:opacity-60">{busy ? "Cancelling…" : "Yes, cancel"}</button>
            <button type="button" onClick={() => setConfirming(false)} className="min-h-11 rounded-lg border border-line px-4 font-semibold">Keep order</button></div>}
    </div>
  );
}
