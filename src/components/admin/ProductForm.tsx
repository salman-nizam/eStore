"use client";

import { useState } from "react";
import type { FormOptions } from "./form-options";

type Tier = { minQty: number; price: number };
type VariantRow = { id?: string; sku: string; label: string; price: number | ""; salePrice: number | null | ""; stock: number | ""; reorderLevel: number | ""; minOrderQty: number | ""; isActive: boolean; tiers: Tier[] };
export type FormProduct = {
  id?: string; name: string; categoryId: string; brand: string; shortDescription: string; description: string;
  warrantyMonths: number | null; status: string; attributes: Record<string, string>; images: { url: string; alt: string }[]; variants: VariantRow[];
};

const input = "mt-1 block w-full min-h-11 rounded-lg border border-line bg-white px-3";
const blank = (): VariantRow => ({ sku: "", label: "", price: "", salePrice: "", stock: 0, reorderLevel: 0, minOrderQty: 1, isActive: true, tiers: [] });
const num = (v: number | "" | null | undefined) => (v === "" || v === null || v === undefined ? null : Number(v));

export type FormPerms = { edit: boolean; stock: boolean; archive: boolean };

export default function ProductForm({ options, initial, perms = { edit: true, stock: true, archive: true }, canAddCategory = false }: { options: FormOptions; initial?: FormProduct; perms?: FormPerms; canAddCategory?: boolean }) {
  const [cats, setCats] = useState(options.categories);
  const [adding, setAdding] = useState(false);
  const [newCat, setNewCat] = useState({ name: "", parentId: "" });
  const [catMsg, setCatMsg] = useState<string | null>(null);
  async function addCategory() {
    setCatMsg(null);
    const res = await fetch("/api/admin/categories", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: newCat.name, parentId: newCat.parentId || null, sortOrder: cats.length }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setCatMsg(data.error ?? "Could not add the category"); return; }
    const parent = cats.find((c) => c.id === newCat.parentId);
    setCats((x) => [...x, { id: data.id, name: parent ? `${parent.name} › ${data.name}` : data.name }]);
    setP((x) => ({ ...x, categoryId: data.id }));
    setNewCat({ name: "", parentId: "" }); setAdding(false);
  }
  const [uploading, setUploading] = useState(false);
  const [p, setP] = useState<FormProduct>(initial ?? { name: "", categoryId: "", brand: "", shortDescription: "", description: "", warrantyMonths: null, status: "DRAFT", attributes: {}, images: [], variants: [blank()] });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [stockNote, setStockNote] = useState<Record<string, string>>({});
  const editing = Boolean(p.id);
  const variants = p.variants;

  const setVariant = (i: number, patch: Partial<VariantRow>) => setP({ ...p, variants: variants.map((v, j) => (j === i ? { ...v, ...patch } : v)) });
  const attrs = options.attributes.filter((a) => a.categoryId === null || a.categoryId === p.categoryId);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null); setFieldErrors({});
    const payload = {
      name: p.name, categoryId: p.categoryId, brand: p.brand || null, shortDescription: p.shortDescription || null, description: p.description || null,
      warrantyMonths: num(p.warrantyMonths), status: p.status, attributes: p.attributes,
      images: p.images.filter((i) => i.url.trim()).map((i) => ({ url: i.url, alt: i.alt || null })),
      variants: variants.map((v) => ({
        ...(v.id ? { id: v.id } : { stock: num(v.stock) ?? 0 }),
        sku: v.sku, label: v.label, price: num(v.price) ?? 0, salePrice: num(v.salePrice), reorderLevel: num(v.reorderLevel) ?? 0,
        minOrderQty: num(v.minOrderQty) ?? 1, isActive: v.isActive, tiers: v.tiers.map((t) => ({ minQty: Number(t.minQty), price: Number(t.price) })),
      })),
    };
    const res = await fetch(editing ? `/api/admin/products/${p.id}` : "/api/admin/products", { method: editing ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const body = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setMsg({ ok: false, text: body.error ?? "Could not save" }); setFieldErrors(body.fields ?? {}); return; }
    if (!editing) { window.location.href = `/admin/products/${body.id}`; return; }
    setMsg({ ok: true, text: "Saved" });
  }

  async function adjust(v: VariantRow) {
    const raw = window.prompt(`Change stock for ${v.sku} (use a negative number to remove). Current: ${v.stock}`);
    if (raw === null) return;
    const delta = parseInt(raw, 10);
    if (!Number.isInteger(delta) || delta === 0) { setMsg({ ok: false, text: "Enter a whole number, not zero" }); return; }
    const note = window.prompt("Reason / note (optional)") ?? "";
    const res = await fetch(`/api/admin/variants/${v.id}/stock`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ delta, note: note || null }) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { setMsg({ ok: false, text: body.error ?? "Could not adjust stock" }); return; }
    setP({ ...p, variants: variants.map((x) => (x.id === v.id ? { ...x, stock: body.stock } : x)) });
    setStockNote({ ...stockNote, [v.id!]: "Updated" });
    setMsg({ ok: true, text: `Stock for ${v.sku} is now ${body.stock}` });
  }

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    const list = Array.from(files); // read before any await
    setUploading(true); setMsg(null);
    const added: { url: string; alt: string }[] = [];
    for (const file of list) {
      if (p.images.length + added.length >= 12) { setMsg({ ok: false, text: "You can add up to 12 images" }); break; }
      const fd = new FormData(); fd.append("file", file);
      const res = await fetch("/api/admin/uploads", { method: "POST", body: fd });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { setMsg({ ok: false, text: `${file.name}: ${body.error ?? "upload failed"}` }); continue; }
      added.push({ url: body.url, alt: "" });
    }
    setP((cur) => ({ ...cur, images: [...cur.images, ...added] }));
    setUploading(false);
  }

  async function archive() {
    if (!window.confirm("Archive this product? It will disappear from the store.")) return;
    const res = await fetch(`/api/admin/products/${p.id}`, { method: "DELETE" });
    if (res.ok) window.location.href = "/admin/products"; else setMsg({ ok: false, text: "Could not archive" });
  }

  return (
    <form onSubmit={save} className="space-y-6" noValidate>
      {msg && <p role="alert" className={`rounded-lg border bg-white p-3 ${msg.ok ? "border-success text-success" : "border-danger text-danger"}`}>{msg.text}</p>}
      <section className="grid gap-4 rounded-xl border border-line bg-white p-4 md:grid-cols-2">
        <label className="block md:col-span-2"><span className="font-medium">Name</span><input className={input} value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} required />{fieldErrors.name && <span className="text-sm text-danger">{fieldErrors.name}</span>}</label>
        <label className="block"><span className="font-medium">Category</span>
          <select className={input} value={p.categoryId} onChange={(e) => setP({ ...p, categoryId: e.target.value })} required>
            <option value="">Choose…</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>{fieldErrors.categoryId && <span className="text-sm text-danger">{fieldErrors.categoryId}</span>}
          {canAddCategory && !adding && <button type="button" onClick={() => setAdding(true)} className="mt-1 block text-sm font-semibold underline">+ Add a new category</button>}
        </label>
        {adding && (
          <div className="space-y-2 rounded-lg border border-navy p-3 md:col-span-2" role="group" aria-label="New category">
            <p className="font-medium">New category</p>
            {catMsg && <p role="alert" className="text-sm text-danger">{catMsg}</p>}
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block text-sm font-medium">Name<input className={input} maxLength={100} value={newCat.name} onChange={(e) => setNewCat({ ...newCat, name: e.target.value })} /></label>
              <label className="block text-sm font-medium">Inside (optional)<select className={input} value={newCat.parentId} onChange={(e) => setNewCat({ ...newCat, parentId: e.target.value })}><option value="">Top level</option>{cats.filter((c) => !c.name.includes(" › ")).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
            </div>
            <div className="flex gap-2"><button type="button" onClick={addCategory} disabled={!newCat.name.trim()} className="min-h-11 rounded-lg bg-navy px-4 font-semibold text-white disabled:opacity-50">Add category</button><button type="button" onClick={() => { setAdding(false); setCatMsg(null); }} className="min-h-11 rounded-lg border border-line px-4">Cancel</button></div>
            <p className="text-sm text-muted">Customers see a category once it is switched on and has an active product.</p>
          </div>
        )}
        <label className="block"><span className="font-medium">Brand</span><input className={input} value={p.brand} onChange={(e) => setP({ ...p, brand: e.target.value })} /></label>
        <label className="block"><span className="font-medium">Status</span>
          <select className={input} value={p.status} onChange={(e) => setP({ ...p, status: e.target.value })}><option value="DRAFT">Draft (hidden)</option><option value="ACTIVE">Active (visible)</option><option value="ARCHIVED">Archived</option></select>
          {fieldErrors.status && <span className="text-sm text-danger">{fieldErrors.status}</span>}
        </label>
        <label className="block"><span className="font-medium">Warranty (months)</span><input className={input} type="number" min={0} value={p.warrantyMonths ?? ""} onChange={(e) => setP({ ...p, warrantyMonths: e.target.value === "" ? null : Number(e.target.value) })} /></label>
        <label className="block md:col-span-2"><span className="font-medium">Short description</span><input className={input} value={p.shortDescription} onChange={(e) => setP({ ...p, shortDescription: e.target.value })} /></label>
        <label className="block md:col-span-2"><span className="font-medium">Description</span><textarea className={`${input} min-h-28 py-2`} value={p.description} onChange={(e) => setP({ ...p, description: e.target.value })} /></label>
      </section>

      {attrs.length > 0 && (
        <section className="rounded-xl border border-line bg-white p-4">
          <h2 className="mb-2 font-semibold">Specifications</h2>
          <div className="grid gap-4 md:grid-cols-3">
            {attrs.map((a) => (
              <label key={a.key} className="block"><span className="text-sm">{a.label}{a.unit ? ` (${a.unit})` : ""}</span>
                {a.type === "SELECT" && a.options ? (
                  <select className={input} value={p.attributes[a.key] ?? ""} onChange={(e) => setP({ ...p, attributes: { ...p.attributes, [a.key]: e.target.value } })}><option value="">—</option>{a.options.map((o) => <option key={o}>{o}</option>)}</select>
                ) : (
                  <input className={input} value={p.attributes[a.key] ?? ""} onChange={(e) => setP({ ...p, attributes: { ...p.attributes, [a.key]: e.target.value } })} />
                )}
              </label>
            ))}
          </div>
        </section>
      )}

      <section className="rounded-xl border border-line bg-white p-4">
        <h2 className="mb-1 font-semibold">Images</h2>
        <p className="mb-3 text-sm text-muted">Upload JPG, PNG or WebP photos from your computer (up to 5 MB each, 12 per product). The first image is the main one. You can still paste a link to an image hosted elsewhere.</p>
        <div className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {p.images.map((im, i) => (
            <div key={i} className="rounded-lg border border-line p-2">
              <div className="flex aspect-square items-center justify-center overflow-hidden rounded bg-surface">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {im.url ? <img src={im.url} alt={im.alt || ""} className="h-full w-full object-contain" /> : <span className="text-sm text-muted">No image</span>}
              </div>
              <input aria-label={`Alt text for image ${i + 1}`} className={input} placeholder="Describe the photo" value={im.alt} onChange={(e) => setP({ ...p, images: p.images.map((x, j) => (j === i ? { ...x, alt: e.target.value } : x)) })} />
              {!im.url.startsWith("/uploads/") && <input aria-label={`Image link ${i + 1}`} className={input} placeholder="https://…" value={im.url} onChange={(e) => setP({ ...p, images: p.images.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)) })} />}
              <div className="mt-1 flex gap-1">
                <button type="button" disabled={i === 0} aria-label="Move earlier" className="min-h-11 flex-1 rounded-lg border border-line disabled:opacity-40" onClick={() => setP({ ...p, images: p.images.map((x, j, a) => (j === i - 1 ? a[i] : j === i ? a[i - 1] : x)) })}>←</button>
                <button type="button" disabled={i === p.images.length - 1} aria-label="Move later" className="min-h-11 flex-1 rounded-lg border border-line disabled:opacity-40" onClick={() => setP({ ...p, images: p.images.map((x, j, a) => (j === i + 1 ? a[i] : j === i ? a[i + 1] : x)) })}>→</button>
                <button type="button" className="min-h-11 flex-1 rounded-lg border border-line" onClick={() => setP({ ...p, images: p.images.filter((_, j) => j !== i) })}>Remove</button>
              </div>
            </div>
          ))}
        </div>
        {p.images.length < 12 && (
          <div className="flex flex-wrap gap-2">
            <label className={`inline-flex min-h-11 cursor-pointer items-center rounded-lg bg-navy px-4 font-semibold text-white ${uploading ? "opacity-60" : ""}`}>
              {uploading ? "Uploading…" : "Upload from computer"}
              <input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={uploading} className="sr-only" onChange={(e) => { const input = e.currentTarget; const files = input.files; void upload(files).then(() => { input.value = ""; }); }} />
            </label>
            <button type="button" className="min-h-11 rounded-lg border border-navy px-3" onClick={() => setP({ ...p, images: [...p.images, { url: "", alt: "" }] })}>Add image link</button>
          </div>
        )}
      </section>

      <section className="rounded-xl border border-line bg-white p-4">
        <h2 className="mb-2 font-semibold">Variants (each has its own SKU, price and stock)</h2>
        {fieldErrors.variants && <p className="mb-2 text-sm text-danger">{fieldErrors.variants}</p>}
        <div className="space-y-4">
          {variants.map((v, i) => (
            <div key={v.id ?? i} className="rounded-lg border border-line p-3">
              <div className="grid gap-3 md:grid-cols-4">
                <label className="block"><span className="text-sm">SKU</span><input className={input} value={v.sku} onChange={(e) => setVariant(i, { sku: e.target.value })} /></label>
                <label className="block"><span className="text-sm">Label (e.g. 9W Daylight)</span><input className={input} value={v.label} onChange={(e) => setVariant(i, { label: e.target.value })} /></label>
                <label className="block"><span className="text-sm">Price (Rs.)</span><input className={input} type="number" min={0} value={v.price} onChange={(e) => setVariant(i, { price: e.target.value === "" ? "" : Number(e.target.value) })} /></label>
                <label className="block"><span className="text-sm">Sale price (Rs.)</span><input className={input} type="number" min={0} value={v.salePrice ?? ""} onChange={(e) => setVariant(i, { salePrice: e.target.value === "" ? "" : Number(e.target.value) })} /></label>
                <div className="block">
                  <span className="text-sm">Stock</span>
                  {editing && v.id ? (
                    <div className="mt-1 flex min-h-11 items-center gap-2"><strong>{v.stock}</strong>{perms.stock && <button type="button" className="min-h-11 rounded-lg border border-navy px-3" onClick={() => adjust(v)}>Adjust</button>}</div>
                  ) : <input className={input} type="number" min={0} value={v.stock} onChange={(e) => setVariant(i, { stock: e.target.value === "" ? "" : Number(e.target.value) })} />}
                </div>
                <label className="block"><span className="text-sm">Low-stock alert at</span><input className={input} type="number" min={0} value={v.reorderLevel} onChange={(e) => setVariant(i, { reorderLevel: e.target.value === "" ? "" : Number(e.target.value) })} /></label>
                <label className="block"><span className="text-sm">Minimum order qty</span><input className={input} type="number" min={1} value={v.minOrderQty} onChange={(e) => setVariant(i, { minOrderQty: e.target.value === "" ? "" : Number(e.target.value) })} /></label>
                <label className="flex min-h-11 items-center gap-2 self-end"><input type="checkbox" checked={v.isActive} onChange={(e) => setVariant(i, { isActive: e.target.checked })} /> Active</label>
              </div>
              <div className="mt-3">
                <span className="text-sm font-medium">Bulk prices</span>
                {v.tiers.map((t, k) => (
                  <div key={k} className="mt-1 flex items-center gap-2">
                    <input aria-label="Minimum quantity" className={`${input} max-w-32`} type="number" min={2} value={t.minQty} onChange={(e) => setVariant(i, { tiers: v.tiers.map((x, j) => (j === k ? { ...x, minQty: Number(e.target.value) } : x)) })} />
                    <span>or more at Rs.</span>
                    <input aria-label="Price each" className={`${input} max-w-32`} type="number" min={0} value={t.price} onChange={(e) => setVariant(i, { tiers: v.tiers.map((x, j) => (j === k ? { ...x, price: Number(e.target.value) } : x)) })} />
                    <button type="button" className="min-h-11 rounded-lg border border-line px-3" onClick={() => setVariant(i, { tiers: v.tiers.filter((_, j) => j !== k) })}>Remove</button>
                  </div>
                ))}
                <button type="button" className="mt-2 block min-h-11 rounded-lg border border-line px-3 text-sm" onClick={() => setVariant(i, { tiers: [...v.tiers, { minQty: 10, price: 0 }] })}>Add bulk price</button>
              </div>
              {!v.id && variants.length > 1 && <button type="button" className="mt-2 min-h-11 rounded-lg border border-line px-3 text-sm" onClick={() => setP({ ...p, variants: variants.filter((_, j) => j !== i) })}>Remove variant</button>}
            </div>
          ))}
        </div>
        <button type="button" className="mt-3 min-h-11 rounded-lg border border-navy px-3" onClick={() => setP({ ...p, variants: [...variants, blank()] })}>Add variant</button>
      </section>

      <div className="flex flex-wrap gap-3">
        {(!editing || perms.edit) && <button type="submit" disabled={busy} className="min-h-11 rounded-lg bg-amber px-5 font-semibold text-navy disabled:opacity-60">{busy ? "Saving…" : editing ? "Save changes" : "Create product"}</button>}
        {editing && !perms.edit && <p className="self-center text-sm text-muted">You can view this product but not change its details.</p>}
        {editing && perms.archive && <button type="button" onClick={archive} className="min-h-11 rounded-lg border border-danger px-5 font-semibold text-danger">Archive</button>}
      </div>
    </form>
  );
}
