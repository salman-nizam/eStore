"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

export default function WishlistButton({ productId, initial, signedIn }: { productId: string; initial: boolean; signedIn: boolean }) {
  const router = useRouter();
  const [on, setOn] = useState(initial);
  const [busy, setBusy] = useState(false);
  const cls = "inline-flex min-h-11 items-center gap-2 rounded-lg border border-line bg-white px-4 font-medium";
  if (!signedIn) return <Link href="/login" className={cls}>♡ Sign in to save</Link>;
  return (
    <button type="button" disabled={busy} aria-pressed={on} className={cls} onClick={async () => {
      setBusy(true);
      const res = await fetch(on ? `/api/wishlist/${productId}` : "/api/wishlist", on ? { method: "DELETE" } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ productId }) });
      setBusy(false);
      if (res.ok) { setOn(!on); router.refresh(); }
    }}>
      <span aria-hidden>{on ? "♥" : "♡"}</span> {on ? "Saved to wishlist" : "Save to wishlist"}
    </button>
  );
}
