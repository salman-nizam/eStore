"use client";

import { useState } from "react";

export const inputCls = "mt-1 block w-full min-h-11 rounded-lg border border-line bg-white px-3 text-base";

export function Field({ label, error, hint, required, children }: { label: string; error?: string; hint?: string; required?: boolean; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="font-medium">{label}{required && <span className="text-danger" aria-hidden="true"> *</span>}</span>
      {required && <span className="sr-only"> (required)</span>}
      {hint && <span className="ml-1 text-sm text-muted">{hint}</span>}
      {children}
      {error && <span className="block text-sm text-danger">{error}</span>}
    </label>
  );
}

export type Notice = { ok: boolean; text: string } | null;
export function NoticeBox({ n }: { n: Notice }) {
  if (!n) return null;
  return <p role="alert" className={`rounded-lg border bg-white p-3 ${n.ok ? "border-success text-success" : "border-danger text-danger"}`}>{n.text}</p>;
}

/** Sends JSON and tracks busy/notice/field errors for a small form. */
export function useJsonForm(url: string, method: string, okText: string) {
  const [notice, setNotice] = useState<Notice>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  async function send(body: unknown): Promise<{ ok: boolean; data: any }> {
    setBusy(true); setNotice(null); setErrors({});
    try {
      const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (res.ok) setNotice({ ok: true, text: okText });
      else { setNotice({ ok: false, text: data.error ?? "Could not save" }); setErrors(data.fields ?? {}); }
      return { ok: res.ok, data };
    } catch {
      setNotice({ ok: false, text: "Network problem. Please try again." });
      return { ok: false, data: {} };
    } finally { setBusy(false); }
  }
  return { notice, errors, busy, send, setNotice };
}

export const SubmitButton = ({ busy, children }: { busy: boolean; children: React.ReactNode }) => (
  <button type="submit" disabled={busy} className="min-h-11 rounded-lg bg-amber px-5 font-semibold text-navy disabled:opacity-60">{busy ? "Saving…" : children}</button>
);

export const RequiredNote = () => <p className="text-sm text-muted"><span className="text-danger" aria-hidden="true">*</span> Required</p>;
