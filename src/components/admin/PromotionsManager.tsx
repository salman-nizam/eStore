"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Promo = { id: string; name: string; code: string | null; type: "PERCENT" | "FIXED" | "FREE_SHIPPING"; value: number; minOrderAmount: number; maxDiscount: number | null; freeShipping: boolean; autoApply: boolean; usageLimit: number | null; usedCount: number; startsAt: string | null; endsAt: string | null; isActive: boolean };
type Form = { name: string; code: string; type: Promo["type"]; value: string; minOrderAmount: string; maxDiscount: string; freeShipping: boolean; autoApply: boolean; usageLimit: string; startsAt: string; endsAt: string; isActive: boolean };
const input = "min-h-11 w-full rounded-lg border border-line px-3";
const pk = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" }) : "");
const blank: Form = { name: "", code: "", type: "PERCENT", value: "10", minOrderAmount: "0", maxDiscount: "", freeShipping: false, autoApply: false, usageLimit: "", startsAt: "", endsAt: "", isActive: true };
const toForm = (p: Promo): Form => ({ name: p.name, code: p.code ?? "", type: p.type, value: String(p.value), minOrderAmount: String(p.minOrderAmount), maxDiscount: p.maxDiscount === null ? "" : String(p.maxDiscount), freeShipping: p.freeShipping, autoApply: p.autoApply, usageLimit: p.usageLimit === null ? "" : String(p.usageLimit), startsAt: pk(p.startsAt), endsAt: pk(p.endsAt), isActive: p.isActive });
const num = (v: string) => (v.trim() === "" ? null : Number(v));
const payload = (f: Form) => ({ name: f.name, code: f.code.trim() || null, type: f.type, value: Number(f.value) || 0, minOrderAmount: Number(f.minOrderAmount) || 0, maxDiscount: f.type === "PERCENT" ? num(f.maxDiscount) : null, freeShipping: f.freeShipping, autoApply: f.autoApply, usageLimit: num(f.usageLimit), startsAt: f.startsAt || null, endsAt: f.endsAt || null, isActive: f.isActive });

function describe(p: Promo) {
  const what = p.type === "PERCENT" ? `${p.value}% off` : p.type === "FIXED" ? `Rs. ${p.value.toLocaleString("en-PK")} off` : "Free delivery";
  const ship = p.type !== "FREE_SHIPPING" && p.freeShipping ? " + free delivery" : "";
  const min = p.minOrderAmount ? ` on orders of Rs. ${p.minOrderAmount.toLocaleString("en-PK")}+` : "";
  return `${what}${ship}${min}`;
}

function Editor({ initial, id, onDone, onCancel }: { initial: Form; id?: string; onDone: () => void; onCancel: () => void }) {
  const [f, setF] = useState(initial);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => { setF((p) => ({ ...p, [k]: v })); setErrs((e) => { const { [k]: _, ...r } = e; return r; }); setMsg(null); };
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const body = payload(f);
    setBusy(true); setMsg(null);
    const res = await fetch(id ? `/api/admin/promotions/${id}` : "/api/admin/promotions", { method: id ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.ok) { onDone(); return; }
    setErrs(data.fields ?? {}); setMsg(data.error ?? "Could not save");
  }
  const F = ({ k, label, children }: { k: string; label: string; children: React.ReactNode }) => (<div><label htmlFor={`p-${k}`} className="mb-1 block text-sm font-medium">{label}</label>{children}{errs[k] && <p className="mt-1 text-sm text-danger">{errs[k]}</p>}</div>);
  return (
    <form onSubmit={save} noValidate className="space-y-3 rounded-xl border border-navy bg-white p-4">
      {msg && <p role="alert" className="text-danger">{msg}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <F k="name" label="Offer name (shown to the customer)"><input id="p-name" className={input} maxLength={100} value={f.name} onChange={(e) => set("name", e.target.value)} /></F>
        <F k="type" label="Type">
          <select id="p-type" className={input} value={f.type} onChange={(e) => set("type", e.target.value as Form["type"])}>
            <option value="PERCENT">Percent off</option><option value="FIXED">Fixed amount off</option><option value="FREE_SHIPPING">Free delivery only</option>
          </select>
        </F>
        {f.type !== "FREE_SHIPPING" && <F k="value" label={f.type === "PERCENT" ? "Percent off (1–100)" : "Amount off (Rs.)"}><input id="p-value" inputMode="numeric" className={input} value={f.value} onChange={(e) => set("value", e.target.value.replace(/\D/g, ""))} /></F>}
        {f.type === "PERCENT" && <F k="maxDiscount" label="Cap on the discount (Rs., optional)"><input id="p-maxDiscount" inputMode="numeric" className={input} value={f.maxDiscount} onChange={(e) => set("maxDiscount", e.target.value.replace(/\D/g, ""))} /></F>}
        <F k="minOrderAmount" label="Minimum order (Rs.)"><input id="p-minOrderAmount" inputMode="numeric" className={input} value={f.minOrderAmount} onChange={(e) => set("minOrderAmount", e.target.value.replace(/\D/g, ""))} /></F>
        <F k="code" label={f.autoApply ? "Code (optional)" : "Code the customer types"}><input id="p-code" className={`${input} uppercase`} maxLength={40} value={f.code} onChange={(e) => set("code", e.target.value)} /></F>
        <F k="usageLimit" label="Total uses allowed (blank = unlimited)"><input id="p-usageLimit" inputMode="numeric" className={input} value={f.usageLimit} onChange={(e) => set("usageLimit", e.target.value.replace(/\D/g, ""))} /></F>
        <F k="startsAt" label="Starts (blank = now)"><input id="p-startsAt" type="date" className={input} value={f.startsAt} onChange={(e) => set("startsAt", e.target.value)} /></F>
        <F k="endsAt" label="Ends (blank = no end)"><input id="p-endsAt" type="date" className={input} value={f.endsAt} onChange={(e) => set("endsAt", e.target.value)} /></F>
      </div>
      <div className="space-y-1">
        <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-5" checked={f.autoApply} onChange={(e) => set("autoApply", e.target.checked)} /> Apply automatically (no code needed)</label>
        {f.type !== "FREE_SHIPPING" && <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-5" checked={f.freeShipping} onChange={(e) => set("freeShipping", e.target.checked)} /> Also give free delivery</label>}
        <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-5" checked={f.isActive} onChange={(e) => set("isActive", e.target.checked)} /> Active</label>
      </div>
      <p className="text-sm text-muted">Dates use Pakistan time. The end date is included.</p>
      <div className="flex gap-2">
        <button disabled={busy} className="min-h-11 rounded-lg bg-amber px-5 font-semibold text-navy disabled:opacity-60">{busy ? "Saving…" : "Save offer"}</button>
        <button type="button" onClick={onCancel} className="min-h-11 rounded-lg border border-line px-5">Cancel</button>
      </div>
    </form>
  );
}

type BItem = { text: string; linkUrl: string; active: boolean };
type Banner = { enabled: boolean; items: BItem[] };

function BannerForm({ initial }: { initial: Banner }) {
  const [b, setB] = useState<Banner>(initial);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const setItem = (i: number, patch: Partial<BItem>) => { setB((x) => ({ ...x, items: x.items.map((it, n) => (n === i ? { ...it, ...patch } : it)) })); setMsg(null); setErrs({}); };
  const move = (i: number, d: -1 | 1) => setB((x) => { const items = [...x.items]; const j = i + d; if (j < 0 || j >= items.length) return x; [items[i], items[j]] = [items[j], items[i]]; return { ...x, items }; });
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/banner", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) });
    const data = await res.json().catch(() => ({}));
    if (res.ok) { setErrs({}); setB(data); setMsg({ ok: true, t: "Banner saved" }); } else { setErrs(data.fields ?? {}); setMsg({ ok: false, t: data.error ?? "Could not save" }); }
  }
  return (
    <form onSubmit={save} noValidate className="space-y-3 rounded-xl border border-line bg-white p-4">
      <h2 className="text-lg font-bold">Header banner</h2>
      <p className="text-sm text-muted">Messages glide across the top of every page from right to left, one after another. With a single message it repeats.</p>
      {msg && <p role="alert" className={msg.ok ? "text-success" : "text-danger"}>{msg.t}</p>}
      {errs.items && <p className="text-sm text-danger">{errs.items}</p>}
      <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-5" checked={b.enabled} onChange={(e) => { setB({ ...b, enabled: e.target.checked }); setMsg(null); }} /> Show the banner</label>
      <ol className="space-y-3">
        {b.items.map((it, i) => (
          <li key={i} className="space-y-2 rounded-lg border border-line p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">Message {i + 1}</span>
              <span className="flex gap-1">
                <button type="button" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move message ${i + 1} earlier`} className="min-h-11 min-w-11 rounded-lg border border-line disabled:opacity-40">↑</button>
                <button type="button" disabled={i === b.items.length - 1} onClick={() => move(i, 1)} aria-label={`Move message ${i + 1} later`} className="min-h-11 min-w-11 rounded-lg border border-line disabled:opacity-40">↓</button>
                <button type="button" onClick={() => setB((x) => ({ ...x, items: x.items.filter((_, n) => n !== i) }))} className="min-h-11 rounded-lg border border-danger px-3 text-danger">Remove</button>
              </span>
            </div>
            <div><label htmlFor={`b-text-${i}`} className="mb-1 block text-sm font-medium">Text</label><input id={`b-text-${i}`} className={input} maxLength={160} value={it.text} onChange={(e) => setItem(i, { text: e.target.value })} />{errs[`items.${i}.text`] && <p className="mt-1 text-sm text-danger">{errs[`items.${i}.text`]}</p>}</div>
            <div><label htmlFor={`b-link-${i}`} className="mb-1 block text-sm font-medium">Link (optional), e.g. /sale</label><input id={`b-link-${i}`} className={input} maxLength={200} value={it.linkUrl} onChange={(e) => setItem(i, { linkUrl: e.target.value })} />{errs[`items.${i}.linkUrl`] && <p className="mt-1 text-sm text-danger">{errs[`items.${i}.linkUrl`]}</p>}</div>
            <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-5" checked={it.active} onChange={(e) => setItem(i, { active: e.target.checked })} /> Switched on</label>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={b.items.length >= 10} onClick={() => { setB((x) => ({ ...x, items: [...x.items, { text: "", linkUrl: "", active: true }] })); setMsg(null); }} className="min-h-11 rounded-lg border border-navy px-4 font-semibold disabled:opacity-40">Add a message</button>
        <button className="min-h-11 rounded-lg bg-amber px-5 font-semibold text-navy">Save banner</button>
      </div>
    </form>
  );
}

export default function PromotionsManager({ initial, banner }: { initial: Promo[]; banner: Banner }) {
  const router = useRouter();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const done = () => { setEditing(null); router.refresh(); };
  return (
    <div className="space-y-6">
      <BannerForm initial={banner} />
      <section className="space-y-3">
        <div className="flex items-center justify-between"><h2 className="text-lg font-bold">Offers</h2>{editing !== "new" && <button onClick={() => setEditing("new")} className="min-h-11 rounded-lg bg-navy px-4 font-semibold text-white">Add offer</button>}</div>
        {editing === "new" && <Editor initial={blank} onDone={done} onCancel={() => setEditing(null)} />}
        {initial.length === 0 && editing !== "new" && <p className="text-muted">No offers yet.</p>}
        <ul className="space-y-3">
          {initial.map((p) => (
            <li key={p.id}>
              {editing === p.id ? <Editor id={p.id} initial={toForm(p)} onDone={done} onCancel={() => setEditing(null)} /> : (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-white p-4">
                  <div>
                    <p className="font-semibold">{p.name} {!p.isActive && <span className="ml-1 rounded bg-surface px-2 py-0.5 text-xs text-danger">Off</span>}</p>
                    <p className="text-sm text-muted">{describe(p)} · {p.autoApply ? "automatic" : `code ${p.code}`}{p.autoApply && p.code ? ` / ${p.code}` : ""} · used {p.usedCount}{p.usageLimit !== null ? ` of ${p.usageLimit}` : ""}{p.startsAt || p.endsAt ? ` · ${pk(p.startsAt) || "…"} to ${pk(p.endsAt) || "…"}` : ""}</p>
                  </div>
                  <button onClick={() => setEditing(p.id)} className="min-h-11 rounded-lg border border-navy px-4 font-semibold">Edit</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
