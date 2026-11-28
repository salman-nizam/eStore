"use client";

import { useState } from "react";
import { FEATURES, HOME_BLOCKS, type StorefrontConfig } from "@/lib/storefront-options";

function Toggle({ id, label, help, badge, checked, onChange }: { id: string; label: string; help: string; badge?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <li className="flex items-center justify-between gap-4 border-t border-line py-3 first:border-t-0">
      <div>
        <label htmlFor={id} className="font-medium">{label}{badge && <span className="ml-2 rounded bg-surface px-2 py-0.5 text-xs text-muted">applies from {badge}</span>}</label>
        <p className="text-sm text-muted">{help}</p>
      </div>
      <button id={id} type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className={`min-h-11 min-w-20 shrink-0 rounded-full border px-3 font-semibold ${checked ? "border-success bg-success text-white" : "border-line bg-white"}`}>{checked ? "On" : "Off"}</button>
    </li>
  );
}

export default function StorefrontSettings({ initial }: { initial: StorefrontConfig }) {
  const [cfg, setCfg] = useState(initial);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true); setMsg(null);
    const res = await fetch("/api/admin/storefront", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cfg) });
    setBusy(false);
    setMsg(res.ok ? { ok: true, text: "Saved. Customers see the change straight away." } : { ok: false, text: (await res.json().catch(() => ({}))).error ?? "Could not save" });
  }

  return (
    <div className="space-y-6">
      {msg && <p role="alert" className={`rounded-lg border bg-white p-3 ${msg.ok ? "border-success text-success" : "border-danger text-danger"}`}>{msg.text}</p>}
      <section className="rounded-xl border border-line bg-white p-4">
        <h2 className="mb-2 text-lg font-bold">Home page blocks</h2>
        <ul>{(Object.keys(HOME_BLOCKS) as (keyof typeof HOME_BLOCKS)[]).map((k) => (
          <Toggle key={k} id={`b-${k}`} label={HOME_BLOCKS[k].label} help={HOME_BLOCKS[k].help} checked={cfg.homeBlocks[k]} onChange={(v) => setCfg({ ...cfg, homeBlocks: { ...cfg.homeBlocks, [k]: v } })} />
        ))}</ul>
      </section>
      <section className="rounded-xl border border-line bg-white p-4">
        <h2 className="mb-2 text-lg font-bold">Store features</h2>
        <ul>{(Object.keys(FEATURES) as (keyof typeof FEATURES)[]).map((k) => (
          <Toggle key={k} id={`f-${k}`} label={FEATURES[k].label} help={FEATURES[k].help} badge={FEATURES[k].status === "live" ? undefined : FEATURES[k].status} checked={cfg.features[k]} onChange={(v) => setCfg({ ...cfg, features: { ...cfg.features, [k]: v } })} />
        ))}</ul>
      </section>
      <button onClick={save} disabled={busy} className="min-h-11 rounded-lg bg-amber px-5 font-semibold text-navy disabled:opacity-60">{busy ? "Saving…" : "Save"}</button>
    </div>
  );
}
