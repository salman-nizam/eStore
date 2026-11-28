"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type Item = { text: string; linkUrl: string };

/**
 * Shows the messages one at a time. Each glides right to left; when it has gone, the next one starts
 * (after the last, the first again). Visitors who prefer less motion get a still message that changes every 6 seconds.
 */
export default function BannerTicker({ items }: { items: Item[] }) {
  const [i, setI] = useState(0);
  const [round, setRound] = useState(0); // lets a single message start over
  const [still, setStill] = useState(false);
  useEffect(() => {
    const q = window.matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => setStill(q.matches);
    on(); q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, []);
  useEffect(() => {
    if (!still || items.length < 2) return;
    const t = setInterval(() => setI((n) => (n + 1) % items.length), 6000);
    return () => clearInterval(t);
  }, [still, items.length]);

  const item = items[i % items.length];
  const secs = Math.max(12, Math.min(40, 8 + item.text.length * 0.25)); // longer messages glide a little slower
  const next = () => { if (still) return; if (items.length > 1) setI((n) => (n + 1) % items.length); else setRound((n) => n + 1); };
  return (
    <div role="region" aria-label="Announcements" aria-live="off" className="banner-marquee sticky top-0 z-50 overflow-hidden bg-navy py-2 text-sm font-medium text-white">
      <span key={`${i}-${round}`} onAnimationEnd={next} style={{ ["--banner-secs" as string]: `${secs}s` }} className="banner-marquee-text inline-block whitespace-nowrap px-4">
        {item.linkUrl ? <Link href={item.linkUrl} className="underline">{item.text}</Link> : item.text}
      </span>
    </div>
  );
}
