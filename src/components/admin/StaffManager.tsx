"use client";

import { useState } from "react";
import { PERMISSIONS, ALL_PERMISSIONS, type Permission } from "@/lib/permissions";

type Staff = { id: string; name: string; email: string | null; mobile: string | null; status: "ACTIVE" | "DISABLED"; permissions: string[]; createdAt: string };
const input = "min-h-11 w-full rounded-lg border border-line px-3";

function PermissionBoxes({ value, onChange, idPrefix }: { value: string[]; onChange: (v: string[]) => void; idPrefix: string }) {
  const toggle = (p: Permission) => onChange(value.includes(p) ? value.filter((x) => x !== p) : [...value, p]);
  return (
    <fieldset className="grid gap-1 sm:grid-cols-2">
      <legend className="mb-1 text-sm font-medium">What this person may do</legend>
      {ALL_PERMISSIONS.map((p) => (
        <label key={p} htmlFor={`${idPrefix}-${p}`} className="flex min-h-11 items-start gap-3 rounded-lg border border-line p-2">
          <input id={`${idPrefix}-${p}`} type="checkbox" className="mt-1 size-5" checked={value.includes(p)} onChange={() => toggle(p)} />
          <span><span className="font-medium">{PERMISSIONS[p].label}</span><br /><span className="text-sm text-muted">{PERMISSIONS[p].help}</span></span>
        </label>
      ))}
    </fieldset>
  );
}

async function api(url: string, method: string, body: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, data };
}

function StaffRow({ s, onChange }: { s: Staff; onChange: (s: Staff) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(s.name);
  const [perms, setPerms] = useState(s.permissions);
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<{ ok: boolean; data: any }>, okText: string, after?: (d: any) => void) { // eslint-disable-line @typescript-eslint/no-explicit-any
    setBusy(true); setMsg(null);
    const r = await fn();
    setBusy(false);
    if (r.ok) { setMsg({ ok: true, text: okText }); after?.(r.data); } else setMsg({ ok: false, text: r.data.error ?? "Something went wrong" });
  }
  const save = () => run(() => api(`/api/admin/staff/${s.id}`, "PATCH", { name, permissions: perms }), "Saved", (d) => { onChange({ ...d, createdAt: s.createdAt }); setPerms(d.permissions); });
  const toggleStatus = () => run(() => api(`/api/admin/staff/${s.id}`, "PATCH", { status: s.status === "ACTIVE" ? "DISABLED" : "ACTIVE" }), s.status === "ACTIVE" ? "Disabled and signed out" : "Enabled", (d) => onChange({ ...d, createdAt: s.createdAt }));
  const reset = () => run(() => api(`/api/admin/staff/${s.id}/password`, "POST", { password: pw }), "Password changed. They were signed out everywhere.", () => setPw(""));

  return (
    <li className="rounded-xl border border-line bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-semibold">{s.name} {s.status === "DISABLED" && <span className="ml-1 rounded bg-surface px-2 py-0.5 text-xs text-danger">Disabled</span>}</p>
          <p className="text-sm text-muted">{[s.email, s.mobile].filter(Boolean).join(" · ")} · {s.permissions.length} permission{s.permissions.length === 1 ? "" : "s"}</p>
        </div>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="min-h-11 rounded-lg border border-navy px-4 font-semibold">{open ? "Close" : "Manage"}</button>
      </div>
      {open && (
        <div className="mt-4 space-y-4 border-t border-line pt-4">
          {msg && <p role="alert" className={msg.ok ? "text-success" : "text-danger"}>{msg.text}</p>}
          <div><label htmlFor={`n-${s.id}`} className="mb-1 block text-sm font-medium">Name</label><input id={`n-${s.id}`} className={input} value={name} onChange={(e) => setName(e.target.value)} /></div>
          <PermissionBoxes value={perms} onChange={setPerms} idPrefix={s.id} />
          <button type="button" disabled={busy} onClick={save} className="min-h-11 rounded-lg bg-amber px-5 font-semibold text-navy disabled:opacity-60">Save changes</button>
          <div className="grid gap-2 border-t border-line pt-4 sm:grid-cols-[1fr_auto]">
            <div><label htmlFor={`p-${s.id}`} className="mb-1 block text-sm font-medium">New password (at least 12 characters)</label><input id={`p-${s.id}`} type="text" autoComplete="off" className={input} value={pw} onChange={(e) => setPw(e.target.value)} /></div>
            <button type="button" disabled={busy || pw.length < 12} onClick={reset} className="min-h-11 self-end rounded-lg border border-navy px-4 font-semibold disabled:opacity-50">Set password</button>
          </div>
          <button type="button" disabled={busy} onClick={toggleStatus} className={`min-h-11 rounded-lg border px-4 font-semibold ${s.status === "ACTIVE" ? "border-danger text-danger" : "border-success text-success"}`}>{s.status === "ACTIVE" ? "Disable this account" : "Enable this account"}</button>
        </div>
      )}
    </li>
  );
}

export default function StaffManager({ initial }: { initial: Staff[] }) {
  const [staff, setStaff] = useState(initial);
  const [f, setF] = useState({ name: "", email: "", mobile: "", password: "" });
  const [perms, setPerms] = useState<string[]>(["products.view"]);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null); setErrs({});
    const r = await api("/api/admin/staff", "POST", { ...f, permissions: perms });
    setBusy(false);
    if (r.ok) { setStaff((cur) => [...cur, { ...r.data, createdAt: String(r.data.createdAt) }]); setF({ name: "", email: "", mobile: "", password: "" }); setPerms(["products.view"]); }
    else { setErrs(r.data.fields ?? {}); setMsg(r.data.error ?? "Could not create the account"); }
  }
  const set = (k: keyof typeof f, v: string) => { setF({ ...f, [k]: v }); setErrs((x) => ({ ...x, [k]: "" })); };

  return (
    <div className="space-y-6">
      <ul className="space-y-3">
        {staff.length === 0 && <li className="rounded-xl border border-line bg-white p-6 text-muted">No staff yet. Add the first person below.</li>}
        {staff.map((s) => <StaffRow key={s.id} s={s} onChange={(n) => setStaff((cur) => cur.map((x) => (x.id === n.id ? n : x)))} />)}
      </ul>
      <form onSubmit={create} noValidate className="space-y-4 rounded-xl border border-line bg-white p-4">
        <h2 className="text-lg font-bold">Add a staff member</h2>
        {msg && <p role="alert" className="text-danger">{msg}</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          {([["name", "Full name", true, "text"], ["email", "Email", false, "email"], ["mobile", "Mobile number", false, "tel"], ["password", "Starting password (12+ characters)", true, "text"]] as const).map(([k, label, req, type]) => (
            <div key={k}>
              <label htmlFor={`new-${k}`} className="mb-1 block text-sm font-medium">{label}{req && <span className="text-danger"> *</span>}</label>
              <input id={`new-${k}`} type={type} autoComplete="off" className={input} value={f[k]} onChange={(e) => set(k, e.target.value)} />
              {errs[k] && <p className="mt-1 text-sm text-danger">{errs[k]}</p>}
            </div>
          ))}
        </div>
        <p className="text-sm text-muted">Give an email or a mobile number (or both). Share the starting password privately; they can change it under Profile.</p>
        <PermissionBoxes value={perms} onChange={setPerms} idPrefix="new" />
        <button disabled={busy} className="min-h-11 rounded-lg bg-amber px-5 font-semibold text-navy disabled:opacity-60">{busy ? "Creating…" : "Create staff account"}</button>
      </form>
    </div>
  );
}
