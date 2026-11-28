"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export default function RetryButton({ count }: { count: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    await fetch("/api/admin/notifications/retry", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    setBusy(false);
    router.refresh();
  }
  return <button type="button" disabled={busy} onClick={go} className="min-h-11 rounded-lg border border-navy px-4 font-semibold disabled:opacity-60">{busy ? "Retrying…" : `Retry ${count} failed or skipped message${count === 1 ? "" : "s"}`}</button>;
}
