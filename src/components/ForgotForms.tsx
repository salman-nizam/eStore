"use client";

import Link from "next/link";
import { useState } from "react";

const input = "mt-1 block w-full min-h-11 rounded-lg border border-line bg-white px-3 text-base";
const btn = "min-h-11 w-full rounded-lg bg-amber px-4 font-semibold text-navy disabled:opacity-60";
const req = <span className="text-danger" aria-hidden="true"> *</span>;

export function ForgotForm() {
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (done) return <p role="status" className="rounded-lg border border-success bg-white p-4 text-success">{done}</p>;
  return (
    <form noValidate className="space-y-4" onSubmit={async (e) => {
      e.preventDefault();
      const identifier = String(new FormData(e.currentTarget).get("identifier") ?? "");
      setBusy(true); setError(null);
      const res = await fetch("/api/auth/forgot", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifier }) });
      const data = await res.json().catch(() => ({}));
      setBusy(false);
      if (res.ok) setDone(data.message); else setError(data.error ?? "Something went wrong");
    }}>
      <p className="text-sm text-muted"><span className="text-danger" aria-hidden="true">*</span> Required</p>
      {error && <p role="alert" className="rounded-lg border border-danger bg-white p-3 text-danger">{error}</p>}
      <label className="block"><span className="font-medium">Email{req}</span><input name="identifier" type="email" required autoComplete="email" className={input} /></label>
      <p className="text-sm text-muted">We email a reset link. If you registered with a mobile number only, there is no email to send to; please contact the store.</p>
      <button disabled={busy} className={btn}>{busy ? "Please wait…" : "Send reset link"}</button>
    </form>
  );
}

export function ResetForm({ token }: { token: string }) {
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  if (done) return (
    <div role="status" className="rounded-lg border border-success bg-white p-4">
      <p className="text-success">Your password has been changed.</p>
      <Link href="/login" className="mt-2 inline-flex min-h-11 items-center font-semibold underline">Sign in</Link>
    </div>
  );
  return (
    <form noValidate className="space-y-4" onSubmit={async (e) => {
      e.preventDefault();
      const password = String(new FormData(e.currentTarget).get("password") ?? "");
      setBusy(true); setError(null); setFieldError(null);
      const res = await fetch("/api/auth/reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, password }) });
      const data = await res.json().catch(() => ({}));
      setBusy(false);
      if (res.ok) setDone(true); else { setError(data.error ?? "Something went wrong"); setFieldError(data.fields?.password ?? null); }
    }}>
      <p className="text-sm text-muted"><span className="text-danger" aria-hidden="true">*</span> Required</p>
      {error && <p role="alert" className="rounded-lg border border-danger bg-white p-3 text-danger">{error}</p>}
      <label className="block"><span className="font-medium">New password <span className="text-muted">(at least 8 characters)</span>{req}</span>
        <input name="password" type="password" required minLength={8} autoComplete="new-password" className={input} />
        {fieldError && <span className="text-sm text-danger">{fieldError}</span>}
      </label>
      <button disabled={busy} className={btn}>{busy ? "Please wait…" : "Change password"}</button>
    </form>
  );
}
