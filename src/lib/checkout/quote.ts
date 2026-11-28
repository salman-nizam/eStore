import type { ShippingConfig } from "@/lib/store-config";

/** Delivery charge for a cart subtotal. Free once the subtotal reaches the Owner's threshold (if one is set). */
type Rates = Pick<ShippingConfig, "flatRate" | "freeThreshold"> & { provinceRates?: Record<string, number> };

/** A province may have its own rate; otherwise the flat rate applies. Free once the subtotal reaches the threshold. */
export function shippingFor(subtotal: number, cfg: Rates, province?: string | null): number {
  if (subtotal <= 0) return 0;
  if (cfg.freeThreshold !== null && subtotal >= cfg.freeThreshold) return 0;
  const own = province ? cfg.provinceRates?.[province] : undefined;
  return own ?? cfg.flatRate;
}

/** Prices include tax, so the tax inside a line is informational only and is never added on top. */
export function embeddedTax(lineTotal: number, taxRateBps: number | null): number {
  return taxRateBps ? Math.round((lineTotal * taxRateBps) / (10_000 + taxRateBps)) : 0;
}

export function totalsFor(subtotal: number, cfg: Rates, discount = 0, province?: string | null, freeShipping = false) {
  const shipping = freeShipping ? 0 : shippingFor(subtotal, cfg, province);
  return { subtotal, discount, shipping, tax: 0, total: subtotal - discount + shipping };
}
