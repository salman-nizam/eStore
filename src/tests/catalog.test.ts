import { ALL_PERMISSIONS } from "@/lib/permissions";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db, pool } from "@/lib/db";
import { auditLogs, categories, inventoryTransactions, productVariants, products, users } from "@/db/schema";
import { createSession } from "@/lib/auth/sessions";
import { hashPassword } from "@/lib/auth/password";
import { seed } from "../../scripts/seed";
import { GET as listAdmin, POST as createP } from "@/app/api/admin/products/route";
import { GET as getP, PUT as putP, DELETE as delP } from "@/app/api/admin/products/[id]/route";
import { POST as stockPost } from "@/app/api/admin/variants/[id]/stock/route";
import { POST as createCat } from "@/app/api/admin/categories/route";
import { getCategoryBySlug, getCategoryTree, getProductBySlug, listProducts } from "@/lib/catalog/queries";

const HOST = "localhost:3000";
let staff = "", owner = "", customer = "", catId = "";
let n = 0;
const uniq = () => `${Date.now().toString(36)}${++n}`;

const req = (method: string, path: string, body?: unknown, cookie?: string) =>
  new Request(`http://${HOST}${path}`, {
    method,
    headers: { "content-type": "application/json", host: HOST, origin: `http://${HOST}`, ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

const productBody = (over: Record<string, unknown> = {}) => ({
  name: "Test Bulb " + uniq(),
  categoryId: catId,
  brand: "Philips",
  status: "ACTIVE",
  warrantyMonths: 12,
  attributes: { wattage: "9", color_temperature: "Daylight (6500K)" },
  images: [{ url: "https://example.com/a.jpg", alt: "bulb" }],
  variants: [
    { sku: "B9-" + uniq(), label: "9W Daylight", price: 500, stock: 10, reorderLevel: 3, tiers: [{ minQty: 10, price: 450 }] },
    { sku: "B12-" + uniq(), label: "12W Daylight", price: 700, salePrice: 600, stock: 0 },
  ],
  ...over,
});

beforeAll(async () => {
  await db.execute(sql`DELETE FROM rate_limit_buckets`);
  await seed(process.env.DATABASE_URL!);
  const [cat] = await db.select().from(categories).where(eq(categories.slug, "led-bulbs"));
  catId = cat.id;
  const [s] = await db.insert(users).values({ role: "STAFF", name: "Staff", email: `staff${uniq()}@x.com`, permissions: [...ALL_PERMISSIONS], passwordHash: await hashPassword("password123") }).returning();
  const [c] = await db.insert(users).values({ role: "CUSTOMER", name: "Cust", email: `cust${uniq()}@x.com`, passwordHash: await hashPassword("password123") }).returning();
  const [o] = await db.insert(users).values({ role: "OWNER", name: "Owner", email: `owner${uniq()}@x.com`, passwordHash: await hashPassword("password123") }).returning();
  owner = `ls_session=${(await createSession(o.id)).token}`;
  staff = `ls_session=${(await createSession(s.id)).token}`;
  customer = `ls_session=${(await createSession(c.id)).token}`;
});
afterAll(() => pool.end());

describe("admin access control", () => {
  it("requires sign-in (401) and Owner/Staff role (403)", async () => {
    expect((await listAdmin(req("GET", "/api/admin/products"))).status).toBe(401);
    expect((await listAdmin(req("GET", "/api/admin/products", undefined, customer))).status).toBe(403);
    expect((await createP(req("POST", "/api/admin/products", productBody(), customer))).status).toBe(403);
    expect((await listAdmin(req("GET", "/api/admin/products", undefined, staff))).status).toBe(200);
  });
  it("rejects cross-site writes", async () => {
    const r = new Request(`http://${HOST}/api/admin/products`, { method: "POST", headers: { "content-type": "application/json", host: HOST, origin: "https://evil.example", cookie: staff }, body: JSON.stringify(productBody()) });
    expect((await createP(r)).status).toBe(403);
  });
});

describe("create and read products", () => {
  it("creates a product with variants, tiers, attributes, images, brand, ledger and audit log", async () => {
    const body = productBody();
    const res = await createP(req("POST", "/api/admin/products", body, staff));
    expect(res.status).toBe(201);
    const { id, slug } = await res.json();
    expect(slug).toMatch(/^test-bulb-/);

    const full = await (await getP(req("GET", `/api/admin/products/${id}`, undefined, staff), ctx(id))).json();
    expect(full.product.brand.name).toBe("Philips");
    expect(full.product.variants).toHaveLength(2);
    expect(full.product.variants[0].tiers).toEqual([expect.objectContaining({ minQty: 10, price: 450 })]);
    expect(full.product.attributeValues.map((a: { value: string }) => a.value).sort()).toEqual(["9", "Daylight (6500K)"]);
    expect(full.product.images).toHaveLength(1);

    const v0 = full.product.variants[0];
    const ledger = await db.select().from(inventoryTransactions).where(eq(inventoryTransactions.variantId, v0.id));
    expect(ledger).toEqual([expect.objectContaining({ delta: 10, stockAfter: 10, reason: "INITIAL_STOCK" })]);
    const logs = await db.select().from(auditLogs).where(eq(auditLogs.entityId, id));
    expect(logs.map((l) => l.action)).toContain("product.create");
  });

  it("gives duplicate names unique slugs", async () => {
    const name = "Same Name " + uniq();
    const a = await (await createP(req("POST", "/api/admin/products", productBody({ name }), staff))).json();
    const b = await (await createP(req("POST", "/api/admin/products", productBody({ name }), staff))).json();
    expect(b.slug).toBe(`${a.slug}-2`);
  });

  it("rejects duplicate SKUs (409) without leaving a half-created product", async () => {
    const first = productBody();
    await createP(req("POST", "/api/admin/products", first, staff));
    const dupName = "Dup " + uniq();
    const res = await createP(req("POST", "/api/admin/products", productBody({ name: dupName, variants: [{ sku: first.variants[0].sku, label: "x", price: 1 }] }), staff));
    expect(res.status).toBe(409);
    expect(await db.select().from(products).where(eq(products.name, dupName))).toHaveLength(0);
  });

  it("validates: sale price, tier quantities, duplicate SKUs in one product, unknown attributes, bad option", async () => {
    const bad = async (over: Record<string, unknown>) => (await createP(req("POST", "/api/admin/products", productBody(over), staff))).status;
    expect(await bad({ variants: [{ sku: "S" + uniq(), label: "x", price: 100, salePrice: 100 }] })).toBe(400);
    expect(await bad({ variants: [{ sku: "S" + uniq(), label: "x", price: 100, tiers: [{ minQty: 5, price: 90 }, { minQty: 5, price: 80 }] }] })).toBe(400);
    const s = "S" + uniq();
    expect(await bad({ variants: [{ sku: s, label: "x", price: 100 }, { sku: s.toLowerCase(), label: "y", price: 100 }] })).toBe(400);
    expect(await bad({ attributes: { nonsense: "1" } })).toBe(400);
    expect(await bad({ attributes: { ip_rating: "IP99" } })).toBe(400);
    expect(await bad({ variants: [] })).toBe(400);
    expect(await bad({ categoryId: "00000000-0000-4000-8000-000000000000" })).toBe(400);
    expect(await bad({ status: "ACTIVE", variants: [{ sku: "S" + uniq(), label: "x", price: 100, isActive: false }] })).toBe(400);
  });
});

describe("update, archive and stock", () => {
  it("updates variants in place, adds new ones, and never changes stock through the update", async () => {
    const created = await (await createP(req("POST", "/api/admin/products", productBody(), staff))).json();
    const full = (await (await getP(req("GET", `/api/admin/products/${created.id}`, undefined, staff), ctx(created.id))).json()).product;
    const v0 = full.variants[0];
    const payload = productBody({
      name: "Renamed " + uniq(),
      variants: [
        { id: v0.id, sku: v0.sku, label: "9W Daylight v2", price: 520, stock: 9999 },
        { sku: "NEW-" + uniq(), label: "15W", price: 900, stock: 4 },
        { id: full.variants[1].id, sku: full.variants[1].sku, label: "12W", price: 700, isActive: false },
      ],
    });
    const res = await putP(req("PUT", `/api/admin/products/${created.id}`, payload, staff), ctx(created.id));
    expect(res.status).toBe(200);
    const after = (await (await getP(req("GET", `/api/admin/products/${created.id}`, undefined, staff), ctx(created.id))).json()).product;
    expect(after.slug).toBe(created.slug); // slug is stable
    expect(after.variants).toHaveLength(3);
    const upd = after.variants.find((v: { id: string }) => v.id === v0.id);
    expect(upd.price).toBe(520);
    expect(upd.stock).toBe(10); // unchanged: stock changes only via adjustments
    expect(after.variants.find((v: { isActive: boolean; label: string }) => v.label === "12W").isActive).toBe(false);
    expect(after.variants.find((v: { label: string }) => v.label === "15W").stock).toBe(4);
  });

  it("refuses to update a variant belonging to another product", async () => {
    const a = await (await createP(req("POST", "/api/admin/products", productBody(), staff))).json();
    const b = await (await createP(req("POST", "/api/admin/products", productBody(), staff))).json();
    const bFull = (await (await getP(req("GET", `/api/admin/products/${b.id}`, undefined, staff), ctx(b.id))).json()).product;
    const res = await putP(req("PUT", `/api/admin/products/${a.id}`, productBody({ variants: [{ id: bFull.variants[0].id, sku: "X" + uniq(), label: "x", price: 1 }] }), staff), ctx(a.id));
    expect(res.status).toBe(400);
  });

  it("adjusts stock with a ledger entry, and refuses to go below zero", async () => {
    const created = await (await createP(req("POST", "/api/admin/products", productBody(), staff))).json();
    const v = (await (await getP(req("GET", `/api/admin/products/${created.id}`, undefined, staff), ctx(created.id))).json()).product.variants[0];
    const ok = await stockPost(req("POST", `/api/admin/variants/${v.id}/stock`, { delta: -4, note: "damaged" }, staff), ctx(v.id));
    expect(await ok.json()).toEqual({ stock: 6 });
    const bad = await stockPost(req("POST", `/api/admin/variants/${v.id}/stock`, { delta: -7 }, staff), ctx(v.id));
    expect(bad.status).toBe(409);
    expect((await stockPost(req("POST", `/api/admin/variants/${v.id}/stock`, { delta: 0 }, staff), ctx(v.id))).status).toBe(400);
    const [row] = await db.select().from(productVariants).where(eq(productVariants.id, v.id));
    expect(row.stock).toBe(6);
    const ledger = await db.select().from(inventoryTransactions).where(eq(inventoryTransactions.variantId, v.id));
    expect(ledger.map((l) => l.delta).sort((a, b) => a - b)).toEqual([-4, 10]);
  });

  it("never lets concurrent adjustments oversell or lose updates", async () => {
    const created = await (await createP(req("POST", "/api/admin/products", productBody(), staff))).json();
    const v = (await (await getP(req("GET", `/api/admin/products/${created.id}`, undefined, staff), ctx(created.id))).json()).product.variants[0];
    const results = await Promise.all(Array.from({ length: 15 }, () => stockPost(req("POST", `/api/admin/variants/${v.id}/stock`, { delta: -1 }, staff), ctx(v.id))));
    const statuses = results.map((r) => r.status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(10);
    expect(statuses.filter((s) => s === 409)).toHaveLength(5);
    const [row] = await db.select().from(productVariants).where(eq(productVariants.id, v.id));
    expect(row.stock).toBe(0);
  });

  it("archives products (hidden from the storefront, kept in the database)", async () => {
    const created = await (await createP(req("POST", "/api/admin/products", productBody(), staff))).json();
    expect(await getProductBySlug(created.slug)).not.toBeNull();
    expect((await delP(req("DELETE", `/api/admin/products/${created.id}`, undefined, staff), ctx(created.id))).status).toBe(200);
    expect(await getProductBySlug(created.slug)).toBeNull();
    const [row] = await db.select().from(products).where(eq(products.id, created.id));
    expect(row.status).toBe("ARCHIVED");
  });
});

describe("storefront queries", () => {
  it("shows only ACTIVE products and active variants, with min price, stock and sale flags", async () => {
    const active = await (await createP(req("POST", "/api/admin/products", productBody(), staff))).json();
    const draft = await (await createP(req("POST", "/api/admin/products", productBody({ status: "DRAFT" }), staff))).json();
    const list = await listProducts({ categoryIds: [catId], pageSize: 60 });
    const a = list.items.find((i) => i.slug === active.slug)!;
    expect(a.minPrice).toBe(500); // min(500, sale 600)
    expect(a.inStock).toBe(true);
    expect(a.onSale).toBe(true);
    expect(a.imageUrl).toBe("https://example.com/a.jpg");
    expect(list.items.find((i) => i.slug === draft.slug)).toBeUndefined();
    expect(await getProductBySlug(draft.slug)).toBeNull();
    const detail = await getProductBySlug(active.slug);
    expect(detail!.variants).toHaveLength(2);
  });

  it("sorts by price and paginates", async () => {
    const asc = await listProducts({ categoryIds: [catId], sort: "price_asc", pageSize: 60 });
    const prices = asc.items.map((i) => i.minPrice ?? Infinity);
    expect([...prices].sort((x, y) => x - y)).toEqual(prices);
    const p1 = await listProducts({ categoryIds: [catId], pageSize: 2, page: 1 });
    const p2 = await listProducts({ categoryIds: [catId], pageSize: 2, page: 2 });
    expect(p1.items).toHaveLength(2);
    expect(p1.items[0].id).not.toBe(p2.items[0].id);
    expect(p1.total).toBeGreaterThan(2);
  });

  it("builds the category tree and category pages with children (once they hold products)", async () => {
    const [flood] = await db.select().from(categories).where(eq(categories.slug, "flood-lights"));
    await createP(req("POST", "/api/admin/products", productBody({ categoryId: flood.id }), staff));
    const tree = await getCategoryTree();
    const outdoor = tree.find((c) => c.slug === "outdoor-lighting")!;
    expect(outdoor.children.map((c) => c.slug)).toEqual(["flood-lights"]); // street-lights is empty, so hidden
    const page = await getCategoryBySlug("flood-lights");
    expect(page!.parent!.slug).toBe("outdoor-lighting");
    expect(page!.descendantIds).toContain(flood.id);
    expect(await getCategoryBySlug("nope")).toBeNull();
  });

  it("creates categories with unique slugs", async () => {
    const a = await (await createCat(req("POST", "/api/admin/categories", { name: "Spot Lights" }, owner))).json();
    const b = await (await createCat(req("POST", "/api/admin/categories", { name: "Spot Lights" }, owner))).json();
    expect(b.slug).toBe(`${a.slug}-2`);
  });
});
