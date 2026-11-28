// Browser-safe (no database imports): parsing and building listing URLs.
export type Sort = "relevance" | "newest" | "popular" | "price_asc" | "price_desc";
export const SORT_LABELS: Record<Sort, string> = {
  relevance: "Best match", newest: "Newest", popular: "Most popular", price_asc: "Price: low to high", price_desc: "Price: high to low",
};

export type Filters = {
  q: string;
  sort: Sort;
  page: number;
  brands: string[];
  attrs: Record<string, string[]>;
  inStock: boolean;
  minPrice: number | null;
  maxPrice: number | null;
};

type Raw = Record<string, string | string[] | undefined>;
const many = (v: string | string[] | undefined) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const KEY = /^[a-z0-9_]{1,40}$/;
const price = (v: string | string[] | undefined) => {
  const n = parseInt(many(v)[0] ?? "", 10);
  return Number.isFinite(n) && n >= 0 && n < 100_000_000 ? n : null;
};

export function parseFilters(raw: Raw): Filters {
  const q = (many(raw.q)[0] ?? "").trim().replace(/\s+/g, " ").slice(0, 100);
  const sortIn = many(raw.sort)[0] as Sort | undefined;
  const sort: Sort = sortIn && sortIn in SORT_LABELS && (sortIn !== "relevance" || q) ? sortIn : q ? "relevance" : "newest";
  const attrs: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!k.startsWith("a.")) continue;
    const key = k.slice(2);
    if (!KEY.test(key) || Object.keys(attrs).length >= 10) continue;
    const values = [...new Set(many(v).map((x) => x.trim().slice(0, 100)).filter(Boolean))].slice(0, 20);
    if (values.length) attrs[key] = values;
  }
  let minPrice = price(raw.min);
  let maxPrice = price(raw.max);
  if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) [minPrice, maxPrice] = [maxPrice, minPrice];
  return {
    q, sort,
    page: Math.max(1, parseInt(many(raw.page)[0] ?? "1", 10) || 1),
    brands: [...new Set(many(raw.brand).map((b) => b.trim().slice(0, 100)).filter(Boolean))].slice(0, 20),
    attrs,
    inStock: many(raw.instock)[0] === "1",
    minPrice, maxPrice,
  };
}

/** Query string (with leading "?", or "" when empty) for a listing, with optional overrides. */
export function toQuery(f: Filters, over: Partial<Filters> = {}): string {
  const x = { ...f, ...over };
  const p = new URLSearchParams();
  if (x.q) p.set("q", x.q);
  if (x.sort !== (x.q ? "relevance" : "newest")) p.set("sort", x.sort);
  if (x.page > 1) p.set("page", String(x.page));
  for (const b of x.brands) p.append("brand", b);
  for (const [k, vs] of Object.entries(x.attrs)) for (const v of vs) p.append(`a.${k}`, v);
  if (x.inStock) p.set("instock", "1");
  if (x.minPrice !== null) p.set("min", String(x.minPrice));
  if (x.maxPrice !== null) p.set("max", String(x.maxPrice));
  const s = p.toString();
  return s ? `?${s}` : "";
}

export const hasActiveFilters = (f: Filters) => f.brands.length > 0 || Object.keys(f.attrs).length > 0 || f.inStock || f.minPrice !== null || f.maxPrice !== null;
