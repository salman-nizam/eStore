"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export default function CancelReturnButton({ orderNumber, returnId, keyParam }: { orderNumber: string; returnId: string; keyParam: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  async function go() {
    if (!window.confirm("Cancel this return request?")) return;
    setBusy(true); setMsg(null);
    const res = await fetch(`/api/orders/${orderNumber}/returns/${returnId}/cancel`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: keyParam }) });
    setBusy(false);
    if (res.ok) router.refresh(); else setMsg((await res.json().catch(() => ({}))).error ?? "Could not cancel");
  }
  return (<div>{msg && <p role="alert" className="text-danger">{msg}</p>}<button type="button" disabled={busy} onClick={go} className="min-h-11 rounded-lg border border-danger px-4 font-semibold text-danger disabled:opacity-60">Cancel request</button></div>);
}
