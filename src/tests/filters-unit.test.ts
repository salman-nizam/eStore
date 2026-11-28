import { describe, expect, it } from "vitest";
import { parseFilters, toQuery } from "@/lib/catalog/filters";

describe("parseFilters / toQuery", () => {
  it("parses search, attribute, brand, stock and price filters", () => {
    const f = parseFilters({ q: "  9w   bulb ", "a.wattage": ["9", "12", "9"], "a.ip_rating": "IP65", brand: "philips", instock: "1", min: "100", max: "900", page: "3", sort: "price_asc" });
    expect(f).toMatchObject({ q: "9w bulb", attrs: { wattage: ["9", "12"], ip_rating: ["IP65"] }, brands: ["philips"], inStock: true, minPrice: 100, maxPrice: 900, page: 3, sort: "price_asc" });
  });
  it("round-trips through toQuery", () => {
    const f = parseFilters({ q: "led", "a.wattage": ["9", "12"], brand: ["a", "b"], min: "5", instock: "1", sort: "popular", page: "2" });
    const qs = toQuery(f);
    const again = parseFilters(Object.fromEntries([...new URLSearchParams(qs)].reduce((m, [k, v]) => m.set(k, [...(m.get(k) ?? []), v]), new Map<string, string[]>())));
    expect(again).toEqual(f);
  });
  it("defaults: relevance only with a query, bad values ignored", () => {
    expect(parseFilters({}).sort).toBe("newest");
    expect(parseFilters({ q: "x" }).sort).toBe("relevance");
    expect(parseFilters({ sort: "relevance" }).sort).toBe("newest");
    expect(parseFilters({ sort: "drop table" }).sort).toBe("newest");
    const f = parseFilters({ min: "-5", max: "abc", page: "0" });
    expect(f).toMatchObject({ minPrice: null, maxPrice: null, page: 1 });
  });
  it("drops malformed attribute keys, swaps reversed prices, caps lengths", () => {
    const f = parseFilters({ "a.Bad Key!": "x", "a.ok_key": "y", "a.": "z", min: "900", max: "100", q: "x".repeat(500) });
    expect(Object.keys(f.attrs)).toEqual(["ok_key"]);
    expect([f.minPrice, f.maxPrice]).toEqual([100, 900]);
    expect(f.q).toHaveLength(100);
  });
  it("omits defaults from the URL", () => {
    expect(toQuery(parseFilters({}))).toBe("");
    expect(toQuery(parseFilters({ q: "led" }))).toBe("?q=led");
  });
});
