import { describe, expect, it } from "vitest";
import { lineIssues, unitPriceFor } from "@/lib/cart/pricing";

const v = { price: 500, salePrice: null as number | null, tiers: [{ minQty: 10, price: 450 }, { minQty: 50, price: 400 }] };

describe("unitPriceFor", () => {
  it("uses the list price, or the sale price when there is one", () => {
    expect(unitPriceFor({ ...v, tiers: [] }, 3, true)).toBe(500);
    expect(unitPriceFor({ ...v, salePrice: 450, tiers: [] }, 3, true)).toBe(450);
  });
  it("applies the best bulk tier reached, only when bulk pricing is on", () => {
    expect(unitPriceFor(v, 9, true)).toBe(500);
    expect(unitPriceFor(v, 10, true)).toBe(450);
    expect(unitPriceFor(v, 49, true)).toBe(450);
    expect(unitPriceFor(v, 50, true)).toBe(400);
    expect(unitPriceFor(v, 500, false)).toBe(500);
  });
  it("never charges more than the sale price because of a tier", () => {
    expect(unitPriceFor({ ...v, salePrice: 380 }, 10, true)).toBe(380);
    expect(unitPriceFor({ ...v, salePrice: 420 }, 10, true)).toBe(420);
    expect(unitPriceFor({ ...v, salePrice: 420 }, 50, true)).toBe(400);
  });
});

describe("lineIssues", () => {
  const ok = { productActive: true, categoryVisible: true, variantActive: true, stock: 5, minOrderQty: 1 };
  it("passes a normal line", () => expect(lineIssues(ok, 2)).toEqual({ unavailable: false, issues: [] }));
  it("flags unavailable products, categories and variants", () => {
    for (const bad of [{ productActive: false }, { categoryVisible: false }, { variantActive: false }]) expect(lineIssues({ ...ok, ...bad }, 1).unavailable).toBe(true);
  });
  it("flags stock and minimum order problems", () => {
    expect(lineIssues({ ...ok, stock: 0 }, 1).issues).toEqual(["Out of stock"]);
    expect(lineIssues(ok, 6).issues).toEqual(["Only 5 available"]);
    expect(lineIssues({ ...ok, minOrderQty: 4 }, 2).issues).toEqual(["Minimum order is 4"]);
  });
});
