"use client";

import { useState } from "react";
import type { StoreSettings } from "@/lib/store-config";
import { PROVINCES } from "@/lib/provinces";

const input = "min-h-11 w-full rounded-lg border border-line px-3";

function Field({ id, label, required, error, children, help }: { id: string; label: string; required?: boolean; error?: string; help?: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium">{label}{required && <span className="text-danger"> *</span>}</label>
      {children}
      {help && <p className="mt-1 text-sm text-muted">{help}</p>}
      {error && <p className="mt-1 text-sm text-danger">{error}</p>}
    </div>
  );
}

export default function StoreSettingsForm({ initial }: { initial: StoreSettings }) {
  const [s, setS] = useState(initial);
  const [threshold, setThreshold] = useState(initial.shipping.freeThreshold === null ? "" : String(initial.shipping.freeThreshold));
  const [prov, setProv] = useState<Record<string, string>>(Object.fromEntries(Object.entries(initial.shipping.provinceRates).map(([k, v]) => [k, String(v)])));
  const [couriers, setCouriers] = useState(initial.shipping.couriers.join(", "));
  const [days, setDays] = useState(String(initial.returns.windowDays));
  const [rate, setRate] = useState(String(initial.shipping.flatRate));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true); setMsg(null); setErrs({});
    const body = { name: s.name, bank: s.bank, payments: s.payments, returns: { windowDays: days.trim() === "" ? NaN : Number(days) }, shipping: { flatRate: rate.trim() === "" ? NaN : Number(rate), freeThreshold: threshold.trim() === "" ? null : Number(threshold), provinceRates: Object.fromEntries(Object.entries(prov).filter(([, v]) => v.trim() !== "").map(([k, v]) => [k, Number(v)])), couriers: couriers.split(",").map((c) => c.trim()).filter(Boolean) } };
    const res = await fetch("/api/admin/store", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.ok) { setS(data); setMsg({ ok: true, text: "Saved. The change is live on the store." }); }
    else { setErrs(data.fields ?? {}); setMsg({ ok: false, text: data.error ?? "Could not save" }); }
  }
  const bank = (k: keyof StoreSettings["bank"], v: string) => setS({ ...s, bank: { ...s.bank, [k]: v } });

  return (
    <div className="space-y-6">
      {msg && <p role="alert" className={`rounded-lg border bg-white p-3 ${msg.ok ? "border-success text-success" : "border-danger text-danger"}`}>{msg.text}</p>}
      <section className="space-y-3 rounded-xl border border-line bg-white p-4">
        <h2 className="text-lg font-bold">Store name</h2>
        <Field id="name" label="Name shown in the header, emails and page titles" required error={errs.name}>
          <input id="name" className={input} value={s.name} maxLength={60} onChange={(e) => setS({ ...s, name: e.target.value })} />
        </Field>
      </section>
      <section className="space-y-3 rounded-xl border border-line bg-white p-4">
        <h2 className="text-lg font-bold">Shipping</h2>
        {!initial.shipping.configured && <p className="rounded-lg bg-surface p-3 text-sm">Shipping has not been set yet, so orders are currently charged Rs. 0 for delivery. Save a rate to change that.</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="rate" label="Delivery charge (Rs.)" required error={errs["shipping.flatRate"]} help="One flat rate for all of Pakistan. Enter 0 for free delivery.">
            <input id="rate" inputMode="numeric" className={input} value={rate} onChange={(e) => setRate(e.target.value)} />
          </Field>
          <Field id="free" label="Free delivery above (Rs.)" error={errs["shipping.freeThreshold"]} help="Leave empty if delivery is never free. Compared with the cart subtotal.">
            <input id="free" inputMode="numeric" className={input} value={threshold} onChange={(e) => setThreshold(e.target.value)} />
          </Field>
        </div>
        <div>
          <h3 className="mb-1 font-semibold">Different charge for a province (optional)</h3>
          <p className="mb-2 text-sm text-muted">Leave a box empty to use the delivery charge above. Enter 0 for free delivery to that province. The free-delivery threshold still applies.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {PROVINCES.map((p) => (
              <Field key={p} id={`pr-${p}`} label={p} error={errs[`shipping.provinceRates.${p}`]}>
                <input id={`pr-${p}`} inputMode="numeric" placeholder={`Same as above (${rate || "0"})`} className={input} value={prov[p] ?? ""} onChange={(e) => setProv({ ...prov, [p]: e.target.value })} />
              </Field>
            ))}
          </div>
        </div>
        <Field id="couriers" label="Couriers you use (comma separated)" error={errs["shipping.couriers"]} help="Offered as suggestions when staff ship an order, e.g. TCS, Leopards, Trax.">
          <input id="couriers" className={input} value={couriers} onChange={(e) => setCouriers(e.target.value)} />
        </Field>
      </section>
      <section className="space-y-3 rounded-xl border border-line bg-white p-4">
        <h2 className="text-lg font-bold">Payment methods</h2>
        <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-5" checked={s.payments.cod} onChange={(e) => setS({ ...s, payments: { ...s.payments, cod: e.target.checked } })} /> Cash on delivery</label>
        <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-5" checked={s.payments.bankTransfer} onChange={(e) => setS({ ...s, payments: { ...s.payments, bankTransfer: e.target.checked } })} /> Bank transfer (customer pays first, staff verify the payment)</label>
        {errs["payments.cod"] && <p className="text-sm text-danger">{errs["payments.cod"]}</p>}
        <p className="text-sm text-muted">Card, JazzCash and Easypaisa are planned for a later release and need a payment provider account.</p>
      </section>
      <section className="space-y-3 rounded-xl border border-line bg-white p-4">
        <h2 className="text-lg font-bold">Bank account for transfers</h2>
        {errs["bank.bankName"] && <p className="text-sm text-danger">{errs["bank.bankName"]}</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="bn" label="Bank name"><input id="bn" className={input} value={s.bank.bankName} onChange={(e) => bank("bankName", e.target.value)} /></Field>
          <Field id="at" label="Account title"><input id="at" className={input} value={s.bank.accountTitle} onChange={(e) => bank("accountTitle", e.target.value)} /></Field>
          <Field id="an" label="Account number"><input id="an" className={input} value={s.bank.accountNumber} onChange={(e) => bank("accountNumber", e.target.value)} /></Field>
          <Field id="ib" label="IBAN (optional)"><input id="ib" className={input} value={s.bank.iban} onChange={(e) => bank("iban", e.target.value)} /></Field>
        </div>
        <Field id="ins" label="Instructions for the customer (optional)" help="For example: send a screenshot of the receipt on WhatsApp."><textarea id="ins" rows={3} maxLength={500} className="w-full rounded-lg border border-line p-3" value={s.bank.instructions} onChange={(e) => bank("instructions", e.target.value)} /></Field>
      </section>
      <section className="space-y-3 rounded-xl border border-line bg-white p-4">
        <h2 className="text-lg font-bold">Returns</h2>
        <Field id="days" label="Return window (days after delivery)" required error={errs["returns.windowDays"]} help="Customers can ask for a return online until this many days after the delivery date. Staff can still start a return for a customer after that.">
          <input id="days" inputMode="numeric" className={input} value={days} onChange={(e) => setDays(e.target.value)} />
        </Field>
      </section>
      <p className="text-sm text-muted">Prices are in whole rupees and include any tax. No separate tax is added at checkout.</p>
      <button onClick={save} disabled={busy} className="min-h-11 rounded-lg bg-amber px-5 font-semibold text-navy disabled:opacity-60">{busy ? "Saving…" : "Save"}</button>
    </div>
  );
}
