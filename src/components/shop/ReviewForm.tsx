"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

const input = "min-h-11 w-full rounded-lg border border-line px-3";
export default function ReviewForm({ productId, existing }: { productId: string; existing: { rating: number; title: string | null; body: string; isHidden: boolean } | null }) {
  const router = useRouter();
  const [rating, setRating] = useState(existing?.rating ?? 0);
  const [title, setTitle] = useState(existing?.title ?? "");
  const [body, setBody] = useState(existing?.body ?? "");
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setMsg(null); setErrs({});
    const res = await fetch("/api/reviews", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ productId, rating, title, body }) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.ok) { setMsg({ ok: true, t: existing ? "Your review was updated." : "Thank you, your review is now shown." }); router.refresh(); }
    else { setErrs(data.fields ?? {}); setMsg({ ok: false, t: data.error ?? "Could not save your review" }); }
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-3 rounded-xl border border-line bg-white p-4">
      <h3 className="font-bold">{existing ? "Your review" : "Write a review"}</h3>
      {existing?.isHidden && <p className="rounded-lg bg-surface p-3 text-sm">The store has hidden your review, so other customers cannot see it.</p>}
      <fieldset>
        <legend className="mb-1 text-sm font-medium">Your rating <span className="text-danger">*</span></legend>
        <div className="flex gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <label key={n} className="cursor-pointer">
              <input type="radio" name="rating" value={n} checked={rating === n} onChange={() => { setRating(n); setErrs((x) => ({ ...x, rating: "" })); }} className="peer sr-only" />
              <span className={`inline-flex size-11 items-center justify-center rounded-lg border text-2xl peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-amber ${n <= rating ? "border-amber text-amber" : "border-line text-line"}`} aria-label={`${n} star${n === 1 ? "" : "s"}`}>★</span>
            </label>
          ))}
        </div>
        {errs.rating && <p className="mt-1 text-sm text-danger">{errs.rating}</p>}
      </fieldset>
      <div><label htmlFor="rv-title" className="mb-1 block text-sm font-medium">Headline (optional)</label><input id="rv-title" maxLength={100} className={input} value={title} onChange={(e) => setTitle(e.target.value)} /></div>
      <div><label htmlFor="rv-body" className="mb-1 block text-sm font-medium">Your review <span className="text-danger">*</span></label><textarea id="rv-body" rows={4} maxLength={2000} className="w-full rounded-lg border border-line px-3 py-2" value={body} onChange={(e) => { setBody(e.target.value); setErrs((x) => ({ ...x, body: "" })); }} />{errs.body && <p className="mt-1 text-sm text-danger">{errs.body}</p>}</div>
      {msg && <p role="status" className={msg.ok ? "text-success" : "text-danger"}>{msg.t}</p>}
      <button disabled={busy} className="min-h-11 rounded-lg bg-amber px-5 font-semibold text-navy disabled:opacity-60">{busy ? "Saving…" : existing ? "Update review" : "Post review"}</button>
    </form>
  );
}
