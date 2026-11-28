"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatPKR } from "@/lib/format";

type V = { id: string; label: string; price: number; salePrice: number | null; stock: number; minOrderQty: number };

/** Price, option chips and a quick Add button for a product tile. The cart route re-checks everything on the server. */
export default function TileBuy({ variants, canBuy }: { variants: V[]; canBuy: boolean }) {
  const router = useRouter();
  const first = variants.find((v) => v.stock > 0) ?? variants[0];
  const [id, setId] = useState(first?.id);
  const [qty, setQty] = useState(first?.minOrderQty ?? 1);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  if (!first) return <p className="mt-1 text-sm text-muted">Currently unavailable</p>;
  const v = variants.find((x) => x.id === id) ?? first;
  const many = variants.length > 1;
  const range = many ? `${formatPKR(Math.min(...variants.map((x) => x.salePrice ?? x.price)))} – ${formatPKR(Math.max(...variants.map((x) => x.salePrice ?? x.price)))}` : null;

  async function add() {
    setBusy(true); setMsg(null);
    const res = await fetch("/api/cart/items", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ variantId: v.id, quantity: qty }) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.ok) { setMsg({ ok: true, t: "Added" }); router.refresh(); } else setMsg({ ok: false, t: data.error ?? "Could not add" });
  }

  return (
    <div className="mt-1 space-y-2">
      <p className="font-bold">
        {v.salePrice !== null && <s className="mr-1 text-sm font-normal text-muted">{formatPKR(v.price)}</s>}
        {formatPKR(v.salePrice ?? v.price)}
        {many && <span className="block text-xs font-normal text-muted">{variants.length} options: {range}</span>}
      </p>
      {many && (
        <ul className="flex flex-wrap gap-1" aria-label="Options">
          {variants.map((o) => (
            <li key={o.id}>
              <button type="button" aria-pressed={o.id === v.id} disabled={o.stock <= 0} onClick={() => { setId(o.id); setQty(o.minOrderQty); setMsg(null); }}
                className={`min-h-9 rounded-md border px-2 text-sm ${o.id === v.id ? "border-navy bg-navy text-white" : "border-line bg-white"} ${o.stock <= 0 ? "text-muted line-through opacity-60" : ""}`}>{o.label}</button>
            </li>
          ))}
        </ul>
      )}
      <p className={`text-sm ${v.stock > 0 ? "text-success" : "text-danger"}`}>{v.stock > 0 ? "In stock" : "Out of stock"}{v.minOrderQty > 1 ? ` · min ${v.minOrderQty}` : ""}</p>
      {canBuy && v.stock > 0 && (
        <div className="flex items-center gap-2">
          <label htmlFor={`q-${v.id}`} className="sr-only">Quantity</label>
          <button type="button" aria-label="Decrease quantity" onClick={() => setQty((q) => Math.max(v.minOrderQty, q - 1))} disabled={qty <= v.minOrderQty} className="min-h-11 min-w-11 rounded-lg border border-line text-lg disabled:opacity-40">−</button>
          <input id={`q-${v.id}`} type="number" inputMode="numeric" min={v.minOrderQty} max={v.stock} value={qty} onChange={(e) => setQty(Math.min(v.stock, Math.max(v.minOrderQty, Math.floor(Number(e.target.value) || v.minOrderQty))))} className="min-h-11 w-full min-w-0 rounded-lg border border-line px-1 text-center" />
          <button type="button" aria-label="Increase quantity" onClick={() => setQty((q) => Math.min(v.stock, q + 1))} disabled={qty >= v.stock} className="min-h-11 min-w-11 rounded-lg border border-line text-lg disabled:opacity-40">+</button>
        </div>
      )}
      {canBuy && (
        <button type="button" onClick={add} disabled={busy || v.stock <= 0} className="min-h-11 w-full rounded-lg bg-amber px-3 font-semibold text-navy disabled:opacity-60">{v.stock <= 0 ? "Out of stock" : busy ? "Adding…" : `Add ${qty > 1 ? qty + " " : ""}to cart`}</button>
      )}
      {msg && <p role="status" className={`text-sm ${msg.ok ? "text-success" : "text-danger"}`}>{msg.t}{msg.ok && <> · <Link href="/cart" className="font-semibold underline">View cart</Link></>}</p>}
    </div>
  );
}
