"use client";

import { useState } from "react";
import type { AdminCategoryRow } from "@/lib/catalog/row";

export default function CategoryManager({ rows }: { rows: AdminCategoryRow[] }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState("");

  async function call(url: string, method: string, body: unknown) {
    const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setMsg({ ok: false, text: data.error ?? "Could not save" }); return false; }
    return true;
  }
  const payload = (r: AdminCategoryRow, over: object) => ({ name: r.name, parentId: r.parentId, imageUrl: r.imageUrl, sortOrder: r.sortOrder, isActive: r.isActive, ...over });

  async function toggle(r: AdminCategoryRow) {
    if (await call(`/api/admin/categories/${r.id}`, "PUT", payload(r, { isActive: !r.isActive }))) window.location.reload();
  }
  async function rename(r: AdminCategoryRow) {
    const next = window.prompt("New name", r.name);
    if (!next || next.trim() === r.name) return;
    if (await call(`/api/admin/categories/${r.id}`, "PUT", payload(r, { name: next.trim() }))) window.location.reload();
  }
  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (await call("/api/admin/categories", "POST", { name, parentId: parentId || null, sortOrder: rows.length })) window.location.reload();
  }

  return (
    <div className="space-y-6">
      {msg && <p role="alert" className={`rounded-lg border bg-white p-3 ${msg.ok ? "border-success text-success" : "border-danger text-danger"}`}>{msg.text}</p>}
      <p className="rounded-lg bg-white p-3 text-sm text-muted">Customers see a category only when it is switched on <strong>and</strong> has at least one active product. Empty categories stay hidden automatically.</p>
      <div className="overflow-x-auto rounded-xl border border-line bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-surface text-muted"><tr><th className="p-3">Category</th><th className="p-3">Active products</th><th className="p-3">Customers see it?</th><th className="p-3">Switch</th><th className="p-3" /></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-line">
                <td className="p-3 font-medium">{r.parentName ? `${r.parentName} › ` : ""}{r.name}</td>
                <td className="p-3">{r.activeProducts}</td>
                <td className="p-3">{r.visible ? <span className="font-semibold text-success">Visible</span> : <span className="text-danger">Hidden: {r.hiddenReason}</span>}</td>
                <td className="p-3">
                  <button type="button" role="switch" aria-checked={r.isActive} aria-label={`${r.name} active`} onClick={() => toggle(r)} className={`min-h-11 min-w-20 rounded-full border px-3 font-semibold ${r.isActive ? "border-success bg-success text-white" : "border-line bg-white"}`}>{r.isActive ? "On" : "Off"}</button>
                </td>
                <td className="p-3"><button type="button" className="min-h-11 rounded-lg border border-line px-3" onClick={() => rename(r)}>Rename</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form onSubmit={add} className="flex flex-wrap items-end gap-3 rounded-xl border border-line bg-white p-4">
        <label className="block"><span className="text-sm">New category name</span><input className="mt-1 block min-h-11 rounded-lg border border-line px-3" value={name} onChange={(e) => setName(e.target.value)} required /></label>
        <label className="block"><span className="text-sm">Inside (optional)</span>
          <select className="mt-1 block min-h-11 rounded-lg border border-line px-3" value={parentId} onChange={(e) => setParentId(e.target.value)}>
            <option value="">Top level</option>{rows.filter((r) => !r.parentName).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </label>
        <button className="min-h-11 rounded-lg bg-amber px-4 font-semibold text-navy">Add category</button>
      </form>
    </div>
  );
}
