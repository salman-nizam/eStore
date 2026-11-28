"use client";

import { useState } from "react";

type Mode = "login" | "register";

const field = "mt-1 block w-full min-h-11 rounded-lg border border-line bg-white px-3 text-base";

export default function AuthForm({ mode }: { mode: Mode }) {
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFieldErrors({});
    const data = Object.fromEntries(new FormData(e.currentTarget).entries()) as Record<string, string>;
    try {
      const res = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (res.ok) {
        const done = await res.json().catch(() => ({}));
        window.location.href = typeof done.next === "string" && done.next.startsWith("/") ? done.next : "/";
        return;
      }
      const body = await res.json().catch(() => ({}));
      setError(body.error ?? "Something went wrong. Please try again.");
      setFieldErrors(body.fields ?? {});
    } catch {
      setError("Network problem. Please try again.");
    }
    setBusy(false);
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      {error && (
        <p role="alert" className="rounded-lg border border-danger bg-white p-3 text-danger">
          {error}
        </p>
      )}
      <p className="text-sm text-muted"><span className="text-danger" aria-hidden="true">*</span> Required{mode === "register" ? ". Give an email or a mobile number (or both)." : ""}</p>
      {mode === "register" ? (
        <>
          <label className="block">
            <span className="font-medium">Full name<span className="text-danger" aria-hidden="true"> *</span></span>
            <input name="name" autoComplete="name" required className={field} />
            {fieldErrors.name && <span className="text-sm text-danger">{fieldErrors.name}</span>}
          </label>
          <label className="block">
            <span className="font-medium">Email <span className="text-muted">(or give a mobile)</span></span>
            <input name="email" type="email" autoComplete="email" className={field} />
            {fieldErrors.email && <span className="text-sm text-danger">{fieldErrors.email}</span>}
          </label>
          <label className="block">
            <span className="font-medium">Mobile <span className="text-muted">(or give an email)</span></span>
            <input name="mobile" type="tel" inputMode="tel" autoComplete="tel" placeholder="0300 1234567" className={field} />
            {fieldErrors.mobile && <span className="text-sm text-danger">{fieldErrors.mobile}</span>}
          </label>
        </>
      ) : (
        <label className="block">
          <span className="font-medium">Email or mobile<span className="text-danger" aria-hidden="true"> *</span></span>
          <input name="identifier" autoComplete="username" required className={field} />
        </label>
      )}
      <label className="block">
        <span className="font-medium">Password<span className="text-danger" aria-hidden="true"> *</span></span>
        <input
          name="password"
          type="password"
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          required
          minLength={mode === "register" ? 8 : undefined}
          className={field}
        />
        {fieldErrors.password && <span className="text-sm text-danger">{fieldErrors.password}</span>}
      </label>
      <button
        type="submit"
        disabled={busy}
        className="min-h-11 w-full rounded-lg bg-amber px-4 font-semibold text-navy disabled:opacity-60"
      >
        {busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
      </button>
      {mode === "login" && <p className="text-center"><a href="/forgot-password" className="inline-flex min-h-11 items-center underline">Forgot your password?</a></p>}
    </form>
  );
}
