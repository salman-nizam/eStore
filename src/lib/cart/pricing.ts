// Pure pricing rules, shared by the cart now and checkout later. No database access here.
export type Tier = { minQty: number; price: number };

/**
 * Unit price for a quantity: the sale price if there is one, otherwise the list price; and when bulk
 * pricing is on, the best matching bulk tier if it is cheaper. Prices are whole rupees, tax-inclusive.
 */
export function unitPriceFor(v: { price: number; salePrice: number | null; tiers: Tier[] }, qty: number, bulkEnabled: boolean): number {
  const base = v.salePrice ?? v.price;
  if (!bulkEnabled) return base;
  const tier = v.tiers.filter((t) => t.minQty <= qty).sort((a, b) => b.minQty - a.minQty)[0];
  return tier ? Math.min(base, tier.price) : base;
}

export const MAX_LINE_QTY = 1000;

export type Availability = { productActive: boolean; categoryVisible: boolean; variantActive: boolean; stock: number; minOrderQty: number };

/** Human-readable problems that would stop this line from being bought. Empty = fine. */
export function lineIssues(a: Availability, qty: number): { unavailable: boolean; issues: string[] } {
  if (!a.productActive || !a.categoryVisible || !a.variantActive) return { unavailable: true, issues: ["No longer available"] };
  const issues: string[] = [];
  if (a.stock <= 0) issues.push("Out of stock");
  else if (qty > a.stock) issues.push(`Only ${a.stock} available`);
  if (qty < a.minOrderQty) issues.push(`Minimum order is ${a.minOrderQty}`);
  return { unavailable: false, issues };
}
