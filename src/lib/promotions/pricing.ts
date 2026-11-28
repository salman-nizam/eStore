// Browser-safe, pure rules. The server is the only place that decides the real discount.
export type Promo = {
  id: string; name: string; code: string | null; type: "PERCENT" | "FIXED" | "FREE_SHIPPING"; value: number;
  minOrderAmount: number; maxDiscount: number | null; freeShipping: boolean; autoApply: boolean;
  usageLimit: number | null; usedCount: number; startsAt: Date | null; endsAt: Date | null; isActive: boolean;
};

export type Evaluation =
  | { ok: true; discount: number; freeShipping: boolean; saving: number }
  | { ok: false; reason: "inactive" | "not_started" | "expired" | "used_up" | "minimum"; shortBy?: number };

/** What a promotion gives on this cart. `shipping` is the delivery charge before any offer, so free shipping can be valued. */
export function evaluate(p: Promo, subtotal: number, shipping: number, now = new Date()): Evaluation {
  if (!p.isActive) return { ok: false, reason: "inactive" };
  if (p.startsAt && now < p.startsAt) return { ok: false, reason: "not_started" };
  if (p.endsAt && now > p.endsAt) return { ok: false, reason: "expired" };
  if (p.usageLimit !== null && p.usedCount >= p.usageLimit) return { ok: false, reason: "used_up" };
  if (subtotal < p.minOrderAmount) return { ok: false, reason: "minimum", shortBy: p.minOrderAmount - subtotal };
  let discount = 0;
  if (p.type === "PERCENT") { discount = Math.floor((subtotal * p.value) / 100); if (p.maxDiscount !== null) discount = Math.min(discount, p.maxDiscount); }
  else if (p.type === "FIXED") discount = Math.min(p.value, subtotal);
  const freeShipping = p.type === "FREE_SHIPPING" || p.freeShipping;
  return { ok: true, discount, freeShipping, saving: discount + (freeShipping ? shipping : 0) };
}

/** One promotion per order: the one that saves the customer most. Ties go to the first in the list. */
export function best(promos: Promo[], subtotal: number, shipping: number, now = new Date()) {
  let top: { promo: Promo; ev: Extract<Evaluation, { ok: true }> } | null = null;
  for (const promo of promos) {
    const ev = evaluate(promo, subtotal, shipping, now);
    if (ev.ok && ev.saving > 0 && (!top || ev.saving > top.ev.saving)) top = { promo, ev };
  }
  return top;
}

export const REASON_TEXT = { inactive: "This code is not valid", not_started: "This offer has not started yet", expired: "This offer has ended", used_up: "This offer has been fully used", minimum: "" } as const;
export const explain = (e: Extract<Evaluation, { ok: false }>) => (e.reason === "minimum" ? `Add Rs. ${(e.shortBy ?? 0).toLocaleString("en-PK")} more to use this offer` : REASON_TEXT[e.reason]);
