"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatPKR } from "@/lib/format";
import { unitPriceFor, type Tier } from "@/lib/cart/pricing";

export type VariantView = { id: string; label: string; sku: string; price: number; salePrice: number | null; stock: number; reorderLevel: number; minOrderQty: number; tiers: Tier[] };

export default function AddToCart({ variants, bulkPricing }: { variants: VariantView[]; bulkPricing: boolean }) {
  const router = useRouter();
  const first = variants.find((v) => v.stock > 0) ?? variants[0];
  const [id, setId] = useState(first.id);
  const [qty, setQty] = useState(first.minOrderQty);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const v = variants.find((x) => x.id === id)!;
  const unit = unitPriceFor(v, qty, bulkPricing);

  function choose(next: VariantView) {
    setId(next.id); setQty(next.minOrderQty); setMsg(null);
  }

  async function add() {
    setBusy(true); setMsg(null);
    const res = await fetch("/api/cart/items", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ variantId: v.id, quantity: qty }) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.ok) { setMsg({ ok: true, text: "Added to your cart" }); router.refresh(); }
    else setMsg({ ok: false, text: data.error ?? "Could not add to cart" });
  }

  return (
    <div>
      <fieldset className="mb-4">
        <legend className="mb-2 font-semibold">Options</legend>
        <ul className="space-y-2">
          {variants.map((o) => (
            <li key={o.id}>
              <label className={`block cursor-pointer rounded-lg border bg-white p-3 ${o.id === id ? "border-navy ring-2 ring-amber" : "border-line"}`}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="flex items-center gap-2 font-medium">
                    <input type="radio" name="variant" className="h-5 w-5 accent-amber" checked={o.id === id} onChange={() => choose(o)} /> {o.label}
                  </span>
                  <span>
                    {o.salePrice !== null && <s className="mr-2 text-sm text-muted">{formatPKR(o.price)}</s>}
                    <strong>{formatPKR(o.salePrice ?? o.price)}</strong>
                  </span>
                </div>
                <p className={`ml-7 text-sm ${o.stock > 0 ? "text-success" : "text-danger"}`}>
                  {o.stock > 0 ? (o.stock <= o.reorderLevel ? `Only ${o.stock} left` : "In stock") : "Out of stock"} · SKU {o.sku}
                </p>
                {bulkPricing && o.tiers.length > 0 && <p className="ml-7 text-sm text-muted">Bulk: {o.tiers.map((t) => `${t.minQty}+ at ${formatPKR(t.price)} each`).join(", ")}</p>}
                {o.minOrderQty > 1 && <p className="ml-7 text-sm text-muted">Minimum order: {o.minOrderQty}</p>}
              </label>
            </li>
          ))}
        </ul>
      </fieldset>

      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="text-sm font-medium">Quantity</span>
          <input type="number" inputMode="numeric" min={v.minOrderQty} max={Math.max(v.stock, v.minOrderQty)} value={qty} disabled={v.stock <= 0}
            onChange={(e) => setQty(Math.max(1, Math.floor(Number(e.target.value) || 1)))}
            className="mt-1 block min-h-11 w-28 rounded-lg border border-line bg-white px-3" />
        </label>
        <button type="button" onClick={add} disabled={busy || v.stock <= 0} className="min-h-11 rounded-lg bg-amber px-6 font-semibold text-navy disabled:opacity-60">
          {v.stock <= 0 ? "Out of stock" : busy ? "Adding…" : "Add to cart"}
        </button>
      </div>
      {v.stock > 0 && <p className="mt-2 text-sm text-muted">Total: <strong>{formatPKR(unit * qty)}</strong>{unit !== (v.salePrice ?? v.price) ? ` (${formatPKR(unit)} each, bulk price)` : ""}</p>}
      {msg && (
        <p role="status" className={`mt-3 rounded-lg border bg-white p-3 ${msg.ok ? "border-success text-success" : "border-danger text-danger"}`}>
          {msg.text} {msg.ok && <Link href="/cart" className="ml-2 font-semibold underline">View cart</Link>}
        </p>
      )}
    </div>
  );
}
