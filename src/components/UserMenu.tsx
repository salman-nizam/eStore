"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

type Item = { href: string; label: string };

export default function UserMenu({ name, items }: { name: string; items: Item[] }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/login";
  }

  const row = "flex min-h-11 w-full items-center px-4 text-left hover:bg-surface";
  return (
    <div ref={root} className="relative">
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-controls="user-menu" onClick={() => setOpen(!open)}
        className="inline-flex min-h-11 max-w-48 items-center gap-2 rounded-lg border border-line px-3 font-medium">
        <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-navy text-sm font-bold text-white">{name.trim().charAt(0).toUpperCase() || "?"}</span>
        <span className="truncate">{name}</span>
        <span aria-hidden className="text-xs">▾</span>
      </button>
      {open && (
        <div id="user-menu" role="menu" className="absolute right-0 z-20 mt-1 w-56 overflow-hidden rounded-xl border border-line bg-white py-1 shadow-lg">
          {items.map((i) => (
            <Link key={i.href} href={i.href} role="menuitem" className={row} onClick={() => setOpen(false)}>{i.label}</Link>
          ))}
          <div className="my-1 border-t border-line" />
          <button type="button" role="menuitem" className={`${row} font-semibold text-danger`} onClick={signOut}>Sign out</button>
        </div>
      )}
    </div>
  );
}
