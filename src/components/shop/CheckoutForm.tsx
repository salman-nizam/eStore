"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { formatPKR } from "@/lib/format";
import { PROVINCES } from "@/lib/provinces";
import { totalsFor } from "@/lib/checkout/quote";

type Addr = { id: string; recipientName: string; mobile: string; province: string; city: string; area: string; line1: string; postalCode: string; isDefault: boolean };
type Props = {
  lines: { key: string; name: string; label: string; qty: number; unit: number; total: number }[];
  subtotal: number;
  rates: { flatRate: number; freeThreshold: number | null; provinceRates: Record<string, number> };
  options: ("COD" | "BANK_TRANSFER")[];
  whatsappAvailable: boolean;
  bank: { bankName: string; accountTitle: string; accountNumber: string; iban: string; instructions: string };
  signedIn: boolean;
  account: { name: string; email: string; mobile: string } | null;
  addresses: Addr[];
};

const input = "min-h-11 w-full rounded-lg border border-line px-3";
function F({ id, label, req, err, children }: { id: string; label: string; req?: boolean; err?: string; children: React.ReactNode }) {
  return (<div><label htmlFor={id} className="mb-1 block text-sm font-medium">{label}{req && <span className="text-danger"> *</span>}</label>{children}{err && <p className="mt-1 text-sm text-danger">{err}</p>}</div>);
}

export default function CheckoutForm({ whatsappAvailable, lines, subtotal, rates, options, bank, signedIn, account, addresses }: Props) {
  const router = useRouter();
  const def = addresses.find((a) => a.isDefault) ?? addresses[0];
  const [f, setF] = useState({
    name: def?.recipientName ?? account?.name ?? "", mobile: def?.mobile ?? account?.mobile ?? "", email: account?.email ?? "",
    province: def?.province ?? "", city: def?.city ?? "", area: def?.area ?? "", line1: def?.line1 ?? "", postalCode: def?.postalCode ?? "", deliveryNotes: "",
  });
  const [addrId, setAddrId] = useState(def?.id ?? "");
  const [payment, setPayment] = useState<string>(options[0] ?? "");
  const [save, setSave] = useState(false);
  const [wa, setWa] = useState(false);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const key = useRef<string>(crypto.randomUUID()); // same key on every retry of this order
  const clearErr = (k: string) => { setErrs((e) => { if (!e[k]) return e; const { [k]: _, ...rest } = e; return rest; }); setMsg(null); };
  const [code, setCode] = useState("");
  const [applied, setApplied] = useState("");
  const [quote, setQuote] = useState<{ subtotal: number; discount: number; shipping: number; total: number; offer: { name: string; code: string | null; auto: boolean } | null; message: string | null } | null>(null);
  const local = totalsFor(subtotal, rates, 0, f.province || null);
  const totals = quote ?? local; // display only; the server decides the real charge
  useEffect(() => { // ask the server what the offers do to this cart
    let live = true;
    fetch("/api/checkout/quote", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ province: f.province, couponCode: applied }) })
      .then((r) => (r.ok ? r.json() : null)).then((q) => { if (live && q) setQuote(q); }).catch(() => undefined);
    return () => { live = false; };
  }, [f.province, applied]);
  const freeAbove = rates.freeThreshold;
  const set = (k: keyof typeof f, v: string) => { setF((p) => ({ ...p, [k]: v })); clearErr(k); };

  function pick(id: string) {
    setAddrId(id);
    const a = addresses.find((x) => x.id === id);
    setErrs({}); setMsg(null);
    if (a) setF((p) => ({ ...p, name: a.recipientName, mobile: a.mobile, province: a.province, city: a.city, area: a.area, line1: a.line1, postalCode: a.postalCode }));
    else setF((p) => ({ ...p, province: "", city: "", area: "", line1: "", postalCode: "" }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setMsg(null); setErrs({});
    const res = await fetch("/api/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...f, paymentMethod: payment, saveAddress: signedIn && !addrId && save, whatsappOptIn: whatsappAvailable && wa, couponCode: applied, idempotencyKey: key.current }) });
    const data = await res.json().catch(() => ({}));
    if (res.ok) { router.push(`/order/${data.orderNumber}?k=${data.key}`); return; }
    setBusy(false);
    setErrs(data.fields ?? {});
    setMsg(data.error ?? "Could not place the order");
  }

  return (
    <form onSubmit={submit} noValidate className="grid gap-6 md:grid-cols-[1fr_22rem]">
      <div className="space-y-6">
        {msg && <p role="alert" className="rounded-lg border border-danger bg-white p-3 text-danger">{msg}</p>}
        <section className="space-y-3 rounded-xl border border-line bg-white p-4">
          <h2 className="text-lg font-bold">Delivery details</h2>
          {addresses.length > 0 && (
            <F id="saved" label="Saved address">
              <select id="saved" className={input} value={addrId} onChange={(e) => pick(e.target.value)}>
                {addresses.map((a) => <option key={a.id} value={a.id}>{a.line1}, {a.area}, {a.city}</option>)}
                <option value="">Enter a new address</option>
              </select>
            </F>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <F id="name" label="Full name" req err={errs.name}><input id="name" autoComplete="name" className={input} value={f.name} onChange={(e) => set("name", e.target.value)} /></F>
            <F id="mobile" label="Mobile number" req err={errs.mobile}><input id="mobile" type="tel" autoComplete="tel" placeholder="0300 1234567" className={input} value={f.mobile} onChange={(e) => set("mobile", e.target.value)} /></F>
            <F id="email" label="Email (optional)" err={errs.email}><input id="email" type="email" autoComplete="email" className={input} value={f.email} onChange={(e) => set("email", e.target.value)} /></F>
            <F id="province" label="Province" req err={errs.province}>
              <select id="province" className={input} value={f.province} onChange={(e) => set("province", e.target.value)}><option value="">Choose…</option>{PROVINCES.map((p) => <option key={p}>{p}</option>)}</select>
            </F>
            <F id="city" label="City" req err={errs.city}><input id="city" autoComplete="address-level2" className={input} value={f.city} onChange={(e) => set("city", e.target.value)} /></F>
            <F id="area" label="Area / neighbourhood" req err={errs.area}><input id="area" className={input} value={f.area} onChange={(e) => set("area", e.target.value)} /></F>
          </div>
          <F id="line1" label="Street address" req err={errs.line1}><input id="line1" autoComplete="street-address" className={input} value={f.line1} onChange={(e) => set("line1", e.target.value)} /></F>
          <div className="grid gap-3 sm:grid-cols-2">
            <F id="postal" label="Postal code (optional)" err={errs.postalCode}><input id="postal" inputMode="numeric" className={input} value={f.postalCode} onChange={(e) => set("postalCode", e.target.value)} /></F>
            <F id="notes" label="Delivery notes (optional)" err={errs.deliveryNotes}><input id="notes" maxLength={300} className={input} value={f.deliveryNotes} onChange={(e) => set("deliveryNotes", e.target.value)} /></F>
          </div>
          {whatsappAvailable && <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-5" checked={wa} onChange={(e) => setWa(e.target.checked)} /> Send my order updates on WhatsApp ({f.mobile || "the mobile number above"})</label>}
          {signedIn && !addrId && <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-5" checked={save} onChange={(e) => setSave(e.target.checked)} /> Save this address to my profile</label>}
        </section>

        <section className="space-y-3 rounded-xl border border-line bg-white p-4">
          <h2 className="text-lg font-bold">Payment</h2>
          {options.length === 0 && <p className="text-danger">No payment method is available right now. Please contact the store.</p>}
          {errs.paymentMethod && <p className="text-sm text-danger">{errs.paymentMethod}</p>}
          {options.includes("COD") && (
            <label className="flex min-h-11 items-start gap-3"><input type="radio" name="pay" className="mt-1 size-5" checked={payment === "COD"} onChange={() => setPayment("COD")} /><span><span className="font-medium">Cash on delivery</span><br /><span className="text-sm text-muted">Pay the courier when your order arrives.</span></span></label>
          )}
          {options.includes("BANK_TRANSFER") && (
            <label className="flex min-h-11 items-start gap-3"><input type="radio" name="pay" className="mt-1 size-5" checked={payment === "BANK_TRANSFER"} onChange={() => setPayment("BANK_TRANSFER")} /><span><span className="font-medium">Bank transfer</span><br /><span className="text-sm text-muted">Transfer the total to our account. We dispatch after we verify your payment.</span></span></label>
          )}
          {payment === "BANK_TRANSFER" && (
            <dl className="rounded-lg bg-surface p-3 text-sm">
              <div>Bank: <b>{bank.bankName}</b></div><div>Account title: <b>{bank.accountTitle}</b></div><div>Account number: <b>{bank.accountNumber}</b></div>
              {bank.iban && <div>IBAN: <b>{bank.iban}</b></div>}
              {bank.instructions && <p className="mt-2">{bank.instructions}</p>}
              <p className="mt-2 text-muted">Use your order number as the payment reference. You will get it on the next page.</p>
            </dl>
          )}
        </section>
      </div>

      <aside aria-label="Order summary" className="h-fit space-y-3 rounded-xl border border-line bg-white p-4">
        <h2 className="text-lg font-bold">Order summary</h2>
        <ul className="space-y-2 text-sm">
          {lines.map((l) => (<li key={l.key} className="flex justify-between gap-2"><span>{l.name} <span className="text-muted">({l.label}) × {l.qty}</span></span><span className="shrink-0">{formatPKR(l.total)}</span></li>))}
        </ul>
        <dl className="space-y-1 border-t border-line pt-3">
          <div className="flex justify-between"><dt>Subtotal</dt><dd>{formatPKR(totals.subtotal)}</dd></div>
          {totals.discount > 0 && <div className="flex justify-between text-success"><dt>Offer{quote?.offer ? `: ${quote.offer.name}` : ""}</dt><dd>− {formatPKR(totals.discount)}</dd></div>}
          <div className="flex justify-between"><dt>Delivery</dt><dd>{totals.shipping === 0 ? "Free" : formatPKR(totals.shipping)}</dd></div>
          {!f.province && (rates.flatRate > 0 || Object.keys(rates.provinceRates).length > 0) && <p className="text-sm text-muted">Delivery charge depends on your province.</p>}
          <div className="flex justify-between text-lg font-bold"><dt>Total</dt><dd>{formatPKR(totals.total)}</dd></div>
        </dl>
        {freeAbove !== null && totals.shipping > 0 && <p className="text-sm text-muted">Free delivery on orders of {formatPKR(freeAbove)} or more.</p>}
        <div>
          <label htmlFor="coupon" className="mb-1 block text-sm font-medium">Discount code</label>
          <div className="flex gap-2">
            <input id="coupon" maxLength={40} className={`${input} uppercase`} value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); setApplied(code.trim()); } }} />
            <button type="button" onClick={() => setApplied(code.trim())} className="min-h-11 rounded-lg border border-navy px-4 font-semibold">Apply</button>
          </div>
          {quote?.message && <p role="status" className="mt-1 text-sm text-danger">{quote.message}</p>}
          {errs.couponCode && <p className="mt-1 text-sm text-danger">{errs.couponCode}</p>}
          {applied && quote?.offer && !quote.message && <p role="status" className="mt-1 text-sm text-success">Code applied</p>}
        </div>
        <p className="text-sm text-muted">Prices include tax. The final total is confirmed by the store when you place the order.</p>
        <button disabled={busy || options.length === 0} className="min-h-11 w-full rounded-lg bg-amber px-4 font-semibold text-navy disabled:opacity-60">{busy ? "Placing order…" : "Place order"}</button>
      </aside>
    </form>
  );
}
