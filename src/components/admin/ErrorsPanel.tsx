"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

type Item = { id: string; source: string; route: string | null; method: string | null; name: string; message: string; stack: string | null; count: number; firstSeen: string; lastSeen: string; status: string };
const btn = "min-h-11 rounded-lg border border-line bg-white px-3 font-medium disabled:opacity-60";

export default function ErrorsPanel({ items, alerts }: { items: Item[]; alerts: { enabled: boolean; recipient: string | null } }) {
  const router = useRouter();
  const [filter, setFilter] = useState<"OPEN" | "RESOLVED" | "ALL">("OPEN");
  const [enabled, setEnabled] = useState(alerts.enabled);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function call(url: string, method: string, body?: unknown) {
    setBusy(true); setNote("");
    try {
      const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setNote(data.error ?? "Failed"); return null; }
      return data;
    } finally { setBusy(false); }
  }
  async function toggle(next: boolean) {
    const d = await call("/api/admin/errors/settings", "PUT", { enabled: next });
    if (d) setEnabled(next);
  }
  async function test() {
    const d = await call("/api/admin/errors/test", "POST");
    if (d) setNote(`Test email sent to ${d.to}. (If email is not set up yet, it only prints in the server log.)`);
  }
  async function resolve(id: string) {
    if (await call(`/api/admin/errors/${id}/resolve`, "POST")) router.refresh();
  }
  const shown = items.filter((i) => filter === "ALL" || i.status === filter);
  return (
    <div className="space-y-4">
      <section className="rounded-lg border border-line bg-white p-4" aria-label="Email alerts">
        <h2 className="mb-1 font-semibold">Email alerts</h2>
        <p className="mb-3 text-sm text-muted">
          {alerts.recipient ? <>Alerts go to <strong>{alerts.recipient}</strong>.</> : <>No email yet: set &quot;Your email for alerts&quot; in Notifications.</>} The same problem emails at most once an hour. Browser-side errors are listed here but never emailed.
        </p>
        <label className="mb-3 flex min-h-11 items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={enabled} disabled={busy} onChange={(e) => toggle(e.currentTarget.checked)} /> Email me when an error happens</label>
        <button className={btn} disabled={busy} onClick={test}>Send a test email</button>
        {note && <p role="status" className="mt-2 text-sm">{note}</p>}
      </section>
      <div className="flex gap-2" role="group" aria-label="Filter">
        {(["OPEN", "RESOLVED", "ALL"] as const).map((f) => <button key={f} className={`${btn} ${filter === f ? "bg-navy text-white" : ""}`} aria-pressed={filter === f} onClick={() => setFilter(f)}>{f === "OPEN" ? "Open" : f === "RESOLVED" ? "Resolved" : "All"}</button>)}
      </div>
      {shown.length === 0 ? <p className="rounded-lg border border-line bg-white p-4 text-muted">Nothing here. </p> : (
        <ul className="space-y-3">
          {shown.map((i) => (
            <li key={i.id} className="rounded-lg border border-line bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold break-words">{i.name}: {i.message}</p>
                  <p className="text-sm text-muted">{[i.source, i.method, i.route].filter(Boolean).join(" · ")} · seen {i.count}× · last {new Date(i.lastSeen).toLocaleString()} · first {new Date(i.firstSeen).toLocaleString()}</p>
                </div>
                {i.status === "OPEN" ? <button className={btn} disabled={busy} onClick={() => resolve(i.id)}>Mark resolved</button> : <span className="rounded bg-surface px-2 py-1 text-sm">Resolved</span>}
              </div>
              {i.stack && <details className="mt-2"><summary className="cursor-pointer text-sm">Technical detail</summary><pre className="mt-2 overflow-x-auto rounded bg-surface p-2 text-xs">{i.stack}</pre></details>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
