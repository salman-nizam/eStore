"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import Stars from "@/components/shop/Stars";

type Row = { id: string; rating: number; title: string | null; body: string; isHidden: boolean; hiddenReason: string | null; createdAt: string; productName: string; productSlug: string; customer: string; customerContact: string };
const input = "min-h-11 w-full rounded-lg border border-line px-3";

function Item({ r }: { r: Row }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function set(hidden: boolean) {
    const why = reason;
    setBusy(true); setMsg(null);
    const res = await fetch(`/api/admin/reviews/${r.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ hidden, reason: why || null }) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.ok) { setAsking(false); setReason(""); router.refresh(); } else setMsg(data.error ?? "Could not save");
  }
  return (
    <li className={`rounded-xl border bg-white p-4 ${r.isHidden ? "border-danger" : "border-line"}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <Stars value={r.rating} /> {r.isHidden && <span className="ml-2 rounded bg-surface px-2 py-0.5 text-xs font-semibold text-danger">Hidden</span>}
          <p className="text-sm text-muted"><Link href={`/p/${r.productSlug}`} className="underline">{r.productName}</Link> · {r.customer} ({r.customerContact}) · {new Date(r.createdAt).toLocaleDateString("en-PK", { dateStyle: "medium" })}</p>
        </div>
        {r.isHidden
          ? <button type="button" disabled={busy} onClick={() => set(false)} className="min-h-11 rounded-lg border border-navy px-4 font-semibold disabled:opacity-60">Show again</button>
          : <button type="button" aria-expanded={asking} onClick={() => setAsking(!asking)} className="min-h-11 rounded-lg border border-danger px-4 font-semibold text-danger">Hide</button>}
      </div>
      {r.title && <p className="mt-2 font-semibold">{r.title}</p>}
      <p className="mt-1 whitespace-pre-line">{r.body}</p>
      {r.isHidden && r.hiddenReason && <p className="mt-1 text-sm text-muted">Reason: {r.hiddenReason}</p>}
      {asking && (
        <div className="mt-3 space-y-2 border-t border-line pt-3">
          <label htmlFor={`why-${r.id}`} className="block text-sm font-medium">Reason (optional, only staff see it)</label>
          <input id={`why-${r.id}`} maxLength={200} className={input} value={reason} onChange={(e) => setReason(e.target.value)} />
          <button type="button" disabled={busy} onClick={() => set(true)} className="min-h-11 rounded-lg bg-danger px-5 font-semibold text-white disabled:opacity-60">Confirm: hide this review</button>
        </div>
      )}
      {msg && <p role="alert" className="mt-2 text-danger">{msg}</p>}
    </li>
  );
}
export default function ReviewModerator({ rows }: { rows: Row[] }) {
  return <ul className="space-y-3">{rows.map((r) => <Item key={r.id} r={r} />)}</ul>;
}
