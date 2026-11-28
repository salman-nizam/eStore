import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db, pool } from "@/lib/db";
import { users } from "@/db/schema";
import { createSession } from "@/lib/auth/sessions";
import { hashPassword } from "@/lib/auth/password";
import { seed } from "../../scripts/seed";
import { POST as createP } from "@/app/api/admin/products/route";
import { POST as createCat, } from "@/app/api/admin/categories/route";
import { PUT as putCat } from "@/app/api/admin/categories/[id]/route";
import { getFacets, getProductBySlug, listProducts } from "@/lib/catalog/queries";

const HOST = "localhost:3000";
let owner = "";
let catId = "", catName = "";
const T = "zq" + Math.random().toString(36).slice(2, 8);
let n = 0;
const req = (method: string, path: string, body?: unknown, cookie?: string) =>
  new Request(`http://${HOST}${path}`, { method, headers: { "content-type": "application/json", host: HOST, origin: `http://${HOST}`, ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const mk = async (name: string, over: Record<string, unknown> = {}) => {
  const res = await createP(req("POST", "/api/admin/products", { name, categoryId: catId, status: "ACTIVE", variants: [{ sku: `plain-${Math.random().toString(36).slice(2, 9)}-${++n}`, label: "std", price: 1000, stock: 5 }], ...over }, owner));
  expect(res.status).toBe(201);
  return (await res.json()) as { id: string; slug: string };
};
const names = async (opts: Parameters<typeof listProducts>[0]) => (await listProducts({ pageSize: 60, ...opts })).items.map((i) => i.name);

let A: { slug: string };

beforeAll(async () => {
  await db.execute(sql`DELETE FROM rate_limit_buckets`);
  await seed(process.env.DATABASE_URL!);
  const [u] = await db.insert(users).values({ role: "OWNER", name: "O", email: `o${T}@x.com`, passwordHash: await hashPassword("password123") }).returning();
  owner = `ls_session=${(await createSession(u.id)).token}`;
  catName = `Cat ${T}`;
  const c = await (await createCat(req("POST", "/api/admin/categories", { name: catName }, owner))).json();
  catId = c.id;

  A = await mk(`${T} Alpha Bulb`, { brand: "Philips", shortDescription: "Energy saving", attributes: { wattage: "9", color_temperature: "Warm White (3000K)" }, variants: [{ sku: `${T}-A1`, label: "9W Warm", price: 400, stock: 5 }] });
  await mk(`${T} Beta Panel`, { brand: "Osram", attributes: { wattage: "18", color_temperature: "Daylight (6500K)" }, variants: [{ sku: `${T}-B1`, label: "18W Day", price: 1200, salePrice: 1000, stock: 0 }] });
  await mk(`${T} Gamma Flood`, { brand: "Philips", attributes: { wattage: "50", ip_rating: "IP65" }, variants: [{ sku: `${T}-C1`, label: "50W", price: 3000, stock: 3 }] });
  await mk(`${T} Hidden Draft`, { status: "DRAFT" });
});
afterAll(() => pool.end());

describe("search", () => {
  it("finds by name word, prefix and case-insensitively; all terms must match", async () => {
    expect(await names({ q: `${T} alpha` })).toEqual([`${T} Alpha Bulb`]);
    expect(await names({ q: `${T.slice(0, 5)}`.toUpperCase() })).toEqual(expect.arrayContaining([`${T} Alpha Bulb`, `${T} Beta Panel`]));
    expect(await names({ q: `alph ${T}` })).toEqual([`${T} Alpha Bulb`]);
    expect(await names({ q: `${T} alpha panel` })).toEqual([]);
  });
  it("finds by SKU, variant label, brand, category name and short description", async () => {
    expect(await names({ q: `${T}-a1` })).toEqual([`${T} Alpha Bulb`]);
    expect(await names({ q: `18w ${T}` })).toEqual([`${T} Beta Panel`]);
    expect(await names({ q: `osram ${T}` })).toEqual([`${T} Beta Panel`]);
    expect(await names({ q: catName })).toHaveLength(3);
    expect(await names({ q: `energy ${T}` })).toEqual([`${T} Alpha Bulb`]);
  });
  it("never returns drafts", async () => {
    expect(await names({ q: "hidden draft" })).toEqual([]);
    expect(await names({ q: T })).not.toContain(`${T} Hidden Draft`);
  });
  it("treats % _ and quotes literally and is safe against injection", async () => {
    expect(await names({ q: "%" })).toEqual([]);
    expect(await names({ q: "_" })).toEqual([]);
    expect(await names({ q: `${T}%` })).toEqual([]);
    expect(await names({ q: `'; DROP TABLE products; --` })).toEqual([]);
    expect(await names({ q: `" OR 1=1 --` })).toEqual([]);
    expect((await listProducts({ pageSize: 1 })).total).toBeGreaterThan(0); // table still there
  });
  it("ranks exact name, then name prefix, then name contains", async () => {
    const T2 = "rk" + Math.random().toString(36).slice(2, 8);
    const other = await (await createCat(req("POST", "/api/admin/categories", { name: `Plain ${Math.random().toString(36).slice(2, 8)}` }, owner))).json();
    await mk(`Zeta ${T2} light`, { categoryId: other.id });
    await mk(`${T2} Prefix Lamp`, { categoryId: other.id });
    await mk(T2, { categoryId: other.id });
    const list = await names({ q: T2 });
    expect(list).toEqual([T2, `${T2} Prefix Lamp`, `Zeta ${T2} light`]);
  });
});

describe("filters", () => {
  it("combines attribute values with OR inside a group and AND between groups", async () => {
    expect((await names({ q: T, attrs: { wattage: ["9", "18"] } })).sort()).toEqual([`${T} Alpha Bulb`, `${T} Beta Panel`]);
    expect(await names({ q: T, attrs: { wattage: ["9", "18"], color_temperature: ["Warm White (3000K)"] } })).toEqual([`${T} Alpha Bulb`]);
    expect(await names({ q: T, attrs: { wattage: ["9"], ip_rating: ["IP65"] } })).toEqual([]);
  });
  it("filters by brand, stock and price (using the sale price)", async () => {
    expect((await names({ q: T, brands: ["philips"] })).sort()).toEqual([`${T} Alpha Bulb`, `${T} Gamma Flood`]);
    expect(await names({ q: T, inStock: true, brands: ["osram"] })).toEqual([]);
    expect(await names({ q: T, minPrice: 500, maxPrice: 1500 })).toEqual([`${T} Beta Panel`]);
    expect(await names({ q: T, maxPrice: 400 })).toEqual([`${T} Alpha Bulb`]);
  });
  it("ignores unknown attribute keys safely (no match, no crash)", async () => {
    expect(await names({ q: T, attrs: { nonsense: ["1"] } })).toEqual([]);
  });
});

describe("facets", () => {
  it("lists values with counts, numeric attributes in numeric order, brands and the price range", async () => {
    const f = await getFacets({ q: T });
    const w = f.attributes.find((a) => a.key === "wattage")!;
    expect(w.values.map((v) => v.value)).toEqual(["9", "18", "50"]);
    expect(w.values.every((v) => v.count === 1)).toBe(true);
    expect(f.brands.map((b) => [b.name, b.count])).toEqual([["Osram", 1], ["Philips", 2]]);
    expect(f.price).toEqual({ min: 400, max: 3000 });
  });
  it("is disjunctive: a group ignores its own selection but respects the others", async () => {
    const f = await getFacets({ q: T, attrs: { wattage: ["9"] } });
    expect(f.attributes.find((a) => a.key === "wattage")!.values.map((v) => v.value)).toEqual(["9", "18", "50"]);
    expect(f.attributes.find((a) => a.key === "color_temperature")!.values.map((v) => v.value)).toEqual(["Warm White (3000K)"]);
    expect(f.attributes.find((a) => a.key === "ip_rating")).toBeUndefined();
    const priced = await getFacets({ q: T, minPrice: 500, maxPrice: 1500 });
    expect(priced.price).toEqual({ min: 400, max: 3000 }); // price group ignores its own filter
  });
  it("is empty when nothing matches", async () => {
    const f = await getFacets({ q: `${T}-nothing-like-this` });
    expect(f.attributes).toEqual([]);
    expect(f.brands).toEqual([]);
    expect(f.price).toBeNull();
  });
});

describe("visibility and paging", () => {
  it("paginates with a stable total", async () => {
    const p1 = await listProducts({ q: T, pageSize: 2, page: 1 });
    const p2 = await listProducts({ q: T, pageSize: 2, page: 2 });
    expect(p1.total).toBe(3);
    expect(p1.pages).toBe(2);
    expect(p1.items).toHaveLength(2);
    expect(p2.items).toHaveLength(1);
    expect(new Set([...p1.items, ...p2.items].map((i) => i.id)).size).toBe(3);
  });
  it("hides products (search, listings and product page) when their category is switched off", async () => {
    expect((await names({ q: T })).length).toBeGreaterThan(0);
    await putCat(req("PUT", `/api/admin/categories/${catId}`, { name: catName, isActive: false }, owner), ctx(catId));
    expect(await names({ q: T })).toEqual([]);
    expect(await names({})).not.toContain(`${T} Alpha Bulb`);
    expect(await getProductBySlug(A.slug)).toBeNull();
    await putCat(req("PUT", `/api/admin/categories/${catId}`, { name: catName, isActive: true }, owner), ctx(catId));
    expect(await getProductBySlug(A.slug)).not.toBeNull();
    expect(await names({ q: `${T} alpha` })).toEqual([`${T} Alpha Bulb`]);
  });
});
void eq;
