"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatPKR } from "@/lib/format";
import type { PricedCart } from "@/lib/cart/service";

export default function CartView({ cart }: { cart: PricedCart }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function call(variantId: string, method: "PATCH" | "DELETE", quantity?: number): Promise<boolean> {
    setBusy(variantId); setMsg(null);
    const res = await fetch(`/api/cart/items/${variantId}`, { method, headers: { "Content-Type": "application/json" }, body: quantity ? JSON.stringify({ quantity }) : undefined });
    setBusy(null);
    if (!res.ok) setMsg((await res.json().catch(() => ({}))).error ?? "Could not update the cart");
    router.refresh();
    return res.ok;
  }

  if (cart.lines.length === 0) {
    return (
      <div className="rounded-xl border border-line bg-white p-6">
        <p className="mb-3">Your cart is empty.</p>
        <Link href="/" className="inline-flex min-h-11 items-center rounded-lg bg-amber px-4 font-semibold text-navy">Continue shopping</Link>
      </div>
    );
  }

  return (
    <div className="grid gap-6 md:grid-cols-[1fr_20rem]">
      <section aria-label="Cart items" className="space-y-3">
        {cart.hasIssues && <p role="alert" className="rounded-lg border border-danger bg-white p-3 text-danger">Some items need your attention before you can check out.</p>}
        {msg && <p role="alert" className="rounded-lg border border-danger bg-white p-3 text-danger">{msg}</p>}
        <ul className="space-y-3">
          {cart.lines.map((l) => (
            <li key={l.variantId} className="flex gap-3 rounded-xl border border-line bg-white p-3">
              <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-surface">
                {l.imageUrl ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={l.imageUrl} alt="" className="h-full w-full object-contain" /> : <span className="text-xs text-muted">No image</span>}
              </div>
              <div className="min-w-0 flex-1">
                <Link href={`/p/${l.productSlug}`} className="font-medium underline">{l.productName}</Link>
                <p className="text-sm text-muted">{l.variantLabel} · SKU {l.sku}</p>
                <p className="text-sm">{formatPKR(l.unitPrice)} each{l.unitPrice < l.listPrice ? <s className="ml-2 text-muted">{formatPKR(l.listPrice)}</s> : null}</p>
                {l.issues.map((i) => <p key={i} className="text-sm font-medium text-danger">{i}</p>)}
                {!l.unavailable && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <label className="text-sm">Qty
                      <input type="number" inputMode="numeric" min={l.minOrderQty} defaultValue={l.quantity} disabled={busy === l.variantId} aria-label={`Quantity for ${l.productName}`}
                        className="ml-2 min-h-11 w-24 rounded-lg border border-line px-2"
                        onBlur={async (e) => {
                          const input = e.target; // keep a reference: the event is gone after the await
                          const q = Math.floor(Number(input.value));
                          const ok = q >= 1 && q !== l.quantity ? await call(l.variantId, "PATCH", q) : false;
                          if (!ok) input.value = String(l.quantity); // refused or unchanged: show the real quantity again
                        }}
                        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
                    </label>
                  </div>
                )}
              </div>
              <div className="flex flex-col items-end justify-between">
                <strong>{l.unavailable ? "—" : formatPKR(l.lineTotal)}</strong>
                <button type="button" disabled={busy === l.variantId} onClick={() => call(l.variantId, "DELETE")} className="min-h-11 rounded-lg border border-line px-3 text-sm">Remove</button>
              </div>
            </li>
          ))}
        </ul>
      </section>
      <aside aria-label="Order summary" className="h-fit rounded-xl border border-line bg-white p-4">
        <h2 className="mb-3 text-lg font-bold">Summary</h2>
        <dl className="space-y-1">
          <div className="flex justify-between"><dt>Items</dt><dd>{cart.itemCount}</dd></div>
          <div className="flex justify-between text-lg font-bold"><dt>Subtotal</dt><dd>{formatPKR(cart.subtotal)}</dd></div>
        </dl>
        <p className="mt-2 text-sm text-muted">Prices include tax. Shipping and any offers are worked out at checkout.</p>
        {cart.hasIssues || cart.itemCount === 0
          ? <button type="button" disabled className="mt-4 min-h-11 w-full cursor-not-allowed rounded-lg bg-line px-4 font-semibold text-muted">Fix the items above to check out</button>
          : <Link href="/checkout" className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-amber px-4 font-semibold text-navy">Checkout</Link>}
      </aside>
    </div>
  );
}
