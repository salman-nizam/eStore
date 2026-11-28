"use client";

import { useState } from "react";
import { Field, NoticeBox, RequiredNote, inputCls, type Notice } from "./ui";

export type AddressRow = { id: string; recipientName: string; mobile: string; province: string; city: string; area: string; line1: string; postalCode: string | null; isDefault: boolean };
const empty = { recipientName: "", mobile: "", province: "", city: "", area: "", line1: "", postalCode: "", isDefault: false };

export default function AddressBook({ initial, provinces, max }: { initial: AddressRow[]; provinces: readonly string[]; max: number }) {
  const [rows, setRows] = useState(initial);
  const [form, setForm] = useState<(typeof empty & { id?: string }) | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function reload() {
    const res = await fetch("/api/account/addresses");
    if (res.ok) setRows((await res.json()).addresses);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setBusy(true); setNotice(null); setErrors({});
    const { id, ...body } = form;
    const res = await fetch(id ? `/api/account/addresses/${id}` : "/api/account/addresses", { method: id ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, postalCode: body.postalCode || null }) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setNotice({ ok: false, text: data.error ?? "Could not save" }); setErrors(data.fields ?? {}); return; }
    setForm(null);
    setNotice({ ok: true, text: "Address saved" });
    await reload();
  }

  async function remove(a: AddressRow) {
    if (!window.confirm(`Delete the address for ${a.recipientName}, ${a.city}?`)) return;
    const res = await fetch(`/api/account/addresses/${a.id}`, { method: "DELETE" });
    if (!res.ok) { setNotice({ ok: false, text: "Could not delete" }); return; }
    setNotice({ ok: true, text: "Address deleted" });
    await reload();
  }

  const set = (k: keyof typeof empty, v: string | boolean) => setForm((f) => (f ? { ...f, [k]: v } : f));

  return (
    <div className="space-y-4">
      <NoticeBox n={notice} />
      {rows.length === 0 && !form && <p className="rounded-xl border border-line bg-white p-4 text-muted">No saved addresses yet.</p>}
      <ul className="space-y-3">
        {rows.map((a) => (
          <li key={a.id} className="rounded-xl border border-line bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-semibold">{a.recipientName} {a.isDefault && <span className="ml-1 rounded bg-amber px-2 py-0.5 text-xs text-navy">Default</span>}</p>
                <p>{a.line1}, {a.area}</p>
                <p>{a.city}, {a.province}{a.postalCode ? ` ${a.postalCode}` : ""}</p>
                <p className="text-muted">{a.mobile}</p>
              </div>
              <div className="flex gap-2">
                <button type="button" className="min-h-11 rounded-lg border border-line px-3" onClick={() => { setErrors({}); setForm({ ...a, postalCode: a.postalCode ?? "" }); }}>Edit</button>
                <button type="button" className="min-h-11 rounded-lg border border-danger px-3 text-danger" onClick={() => remove(a)}>Delete</button>
              </div>
            </div>
          </li>
        ))}
      </ul>

      {form ? (
        <form onSubmit={save} noValidate className="space-y-3 rounded-xl border border-line bg-white p-4">
          <h2 className="font-semibold">{form.id ? "Edit address" : "New address"}</h2>
          <RequiredNote />
          <Field label="Recipient name" required error={errors.recipientName}><input className={inputCls} value={form.recipientName} onChange={(e) => set("recipientName", e.target.value)} autoComplete="name" /></Field>
          <Field label="Mobile" required error={errors.mobile}><input className={inputCls} type="tel" inputMode="tel" placeholder="0300 1234567" value={form.mobile} onChange={(e) => set("mobile", e.target.value)} autoComplete="tel" /></Field>
          <Field label="Province" required error={errors.province}>
            <select className={inputCls} value={form.province} onChange={(e) => set("province", e.target.value)}><option value="">Choose…</option>{provinces.map((p) => <option key={p}>{p}</option>)}</select>
          </Field>
          <Field label="City" required error={errors.city}><input className={inputCls} value={form.city} onChange={(e) => set("city", e.target.value)} autoComplete="address-level2" /></Field>
          <Field label="Area / neighbourhood" required error={errors.area}><input className={inputCls} value={form.area} onChange={(e) => set("area", e.target.value)} /></Field>
          <Field label="Street address" required error={errors.line1}><input className={inputCls} value={form.line1} onChange={(e) => set("line1", e.target.value)} autoComplete="street-address" /></Field>
          <Field label="Postal code" hint="(optional)" error={errors.postalCode}><input className={inputCls} value={form.postalCode} onChange={(e) => set("postalCode", e.target.value)} autoComplete="postal-code" /></Field>
          <label className="flex min-h-11 items-center gap-2"><input type="checkbox" className="h-5 w-5 accent-amber" checked={form.isDefault} onChange={(e) => set("isDefault", e.target.checked)} /> Use as my default address</label>
          <div className="flex gap-2">
            <button disabled={busy} className="min-h-11 rounded-lg bg-amber px-5 font-semibold text-navy disabled:opacity-60">{busy ? "Saving…" : "Save address"}</button>
            <button type="button" className="min-h-11 rounded-lg border border-line px-5" onClick={() => setForm(null)}>Cancel</button>
          </div>
        </form>
      ) : rows.length < max ? (
        <button type="button" className="min-h-11 rounded-lg border border-navy px-4 font-semibold" onClick={() => { setErrors({}); setNotice(null); setForm({ ...empty }); }}>Add address</button>
      ) : (
        <p className="text-sm text-muted">You have reached the limit of {max} saved addresses.</p>
      )}
    </div>
  );
}
