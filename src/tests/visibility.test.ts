import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db, pool } from "@/lib/db";
import { auditLogs, categories, products, users } from "@/db/schema";
import { createSession } from "@/lib/auth/sessions";
import { hashPassword } from "@/lib/auth/password";
import { seed } from "../../scripts/seed";
import { POST as createP } from "@/app/api/admin/products/route";
import { POST as createCat } from "@/app/api/admin/categories/route";
import { PUT as putCat } from "@/app/api/admin/categories/[id]/route";
import { GET as getCfg, PUT as putCfg } from "@/app/api/admin/storefront/route";
import { getCategoryBySlug, getCategoryTree } from "@/lib/catalog/queries";
import { listCategoriesForAdmin } from "@/lib/catalog/admin";
import { getStorefrontConfig } from "@/lib/storefront-config";

const HOST = "localhost:3000";
let owner = "", staff = "", customer = "";
let n = 0;
const uniq = () => `${Date.now().toString(36)}${++n}`;
const req = (method: string, path: string, body?: unknown, cookie?: string) =>
  new Request(`http://${HOST}${path}`, { method, headers: { "content-type": "application/json", host: HOST, origin: `http://${HOST}`, ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const catBody = (name: string, parentId: string | null = null, isActive = true) => ({ name, parentId, isActive });
const product = (categoryId: string, status = "ACTIVE") => ({ name: "P " + uniq(), categoryId, status, variants: [{ sku: "V-" + uniq(), label: "x", price: 100, stock: 1 }] });
const mkCat = async (name: string, parentId: string | null = null) => (await (await createCat(req("POST", "/api/admin/categories", catBody(name, parentId), owner))).json()) as { id: string; slug: string };
const visible = async (slug: string) => (await getCategoryBySlug(slug)) !== null;

beforeAll(async () => {
  await db.execute(sql`DELETE FROM rate_limit_buckets`);
  await seed(process.env.DATABASE_URL!);
  const mk = async (role: "OWNER" | "STAFF" | "CUSTOMER") => {
    const [u] = await db.insert(users).values({ role, name: role, email: `${role}${uniq()}@x.com`, passwordHash: await hashPassword("password123") }).returning();
    return `ls_session=${(await createSession(u.id)).token}`;
  };
  [owner, staff, customer] = await Promise.all([mk("OWNER"), mk("STAFF"), mk("CUSTOMER")]);
});
afterAll(() => pool.end());

describe("categories are visible only when they hold active products", () => {
  it("hides empty categories, and draft-only categories, until an ACTIVE product exists", async () => {
    const c = await mkCat("Empty " + uniq());
    expect(await visible(c.slug)).toBe(false);
    expect((await getCategoryTree()).some((x) => x.id === c.id)).toBe(false);
    await createP(req("POST", "/api/admin/products", product(c.id, "DRAFT"), owner));
    expect(await visible(c.slug)).toBe(false);
    const res = await createP(req("POST", "/api/admin/products", product(c.id, "ACTIVE"), owner));
    expect(res.status).toBe(201);
    expect(await visible(c.slug)).toBe(true);
  });

  it("shows a parent when only a child has products, and hides siblings that are empty", async () => {
    const parent = await mkCat("Parent " + uniq());
    const full = await mkCat("Full " + uniq(), parent.id);
    const empty = await mkCat("Void " + uniq(), parent.id);
    await createP(req("POST", "/api/admin/products", product(full.id), owner));
    const tree = await getCategoryTree();
    const node = tree.find((x) => x.id === parent.id)!;
    expect(node.children.map((c) => c.id)).toEqual([full.id]);
    expect(node.productCount).toBe(1);
    expect(await visible(empty.slug)).toBe(false);
    const page = await getCategoryBySlug(parent.slug);
    expect(page!.descendantIds).toEqual(expect.arrayContaining([parent.id, full.id]));
  });

  it("hides a category that is switched off, with its children, and archived products do not count", async () => {
    const parent = await mkCat("Off " + uniq());
    const child = await mkCat("Kid " + uniq(), parent.id);
    const pr = await (await createP(req("POST", "/api/admin/products", product(child.id), owner))).json();
    expect(await visible(child.slug)).toBe(true);

    expect((await putCat(req("PUT", `/api/admin/categories/${parent.id}`, catBody("Off", null, false), owner), ctx(parent.id))).status).toBe(200);
    expect(await visible(parent.slug)).toBe(false);
    expect(await visible(child.slug)).toBe(false); // ancestor is off

    await putCat(req("PUT", `/api/admin/categories/${parent.id}`, catBody("Off", null, true), owner), ctx(parent.id));
    expect(await visible(child.slug)).toBe(true);

    await db.update(products).set({ status: "ARCHIVED" }).where(eq(products.id, pr.id));
    expect(await visible(child.slug)).toBe(false);
  });

  it("tells the admin why a category is hidden", async () => {
    const off = await mkCat("Why off " + uniq());
    await putCat(req("PUT", `/api/admin/categories/${off.id}`, catBody("x", null, false), owner), ctx(off.id));
    const empty = await mkCat("Why empty " + uniq());
    const rows = await listCategoriesForAdmin();
    expect(rows.find((r) => r.id === off.id)).toMatchObject({ visible: false, hiddenReason: "Switched off" });
    expect(rows.find((r) => r.id === empty.id)).toMatchObject({ visible: false, hiddenReason: "No active products" });
  });
});

describe("Owner-only visibility controls", () => {
  it("only the Owner can create or change categories", async () => {
    const [c] = await db.select().from(categories).where(eq(categories.slug, "led-bulbs"));
    for (const cookie of [staff, customer, undefined]) {
      const expected = cookie === staff || cookie === customer ? 403 : 401;
      expect((await createCat(req("POST", "/api/admin/categories", catBody("Nope"), cookie))).status).toBe(expected);
      expect((await putCat(req("PUT", `/api/admin/categories/${c.id}`, catBody("Nope"), cookie), ctx(c.id))).status).toBe(expected);
    }
  });

  it("storefront settings default to everything on, and only the Owner can read or change them", async () => {
    const cfg = await getStorefrontConfig();
    expect(Object.values(cfg.homeBlocks).every(Boolean)).toBe(true);
    expect(Object.values(cfg.features).every(Boolean)).toBe(true);
    for (const cookie of [staff, customer]) {
      expect((await getCfg(req("GET", "/api/admin/storefront", undefined, cookie))).status).toBe(403);
      expect((await putCfg(req("PUT", "/api/admin/storefront", cfg, cookie))).status).toBe(403);
    }
    expect((await getCfg(req("GET", "/api/admin/storefront", undefined, owner))).status).toBe(200);
  });

  it("the Owner can switch blocks and features off; changes persist and are audited", async () => {
    const cfg = await getStorefrontConfig();
    const next = { homeBlocks: { ...cfg.homeBlocks, newArrivals: false }, features: { ...cfg.features, bulkPricing: false } };
    const res = await putCfg(req("PUT", "/api/admin/storefront", next, owner));
    expect(res.status).toBe(200);
    const after = await getStorefrontConfig();
    expect(after.homeBlocks.newArrivals).toBe(false);
    expect(after.homeBlocks.categoryTiles).toBe(true);
    expect(after.features.bulkPricing).toBe(false);
    const logs = await db.select().from(auditLogs).where(eq(auditLogs.action, "storefront.visibility"));
    expect(logs.length).toBeGreaterThan(0);
    await putCfg(req("PUT", "/api/admin/storefront", cfg, owner)); // restore
  });

  it("rejects unknown or non-boolean settings", async () => {
    const cfg = await getStorefrontConfig();
    expect((await putCfg(req("PUT", "/api/admin/storefront", { ...cfg, homeBlocks: { ...cfg.homeBlocks, hacked: true } }, owner))).status).toBe(400);
    expect((await putCfg(req("PUT", "/api/admin/storefront", { ...cfg, features: { ...cfg.features, search: "yes" } }, owner))).status).toBe(400);
    expect((await putCfg(req("PUT", "/api/admin/storefront", { homeBlocks: cfg.homeBlocks }, owner))).status).toBe(400);
  });
});
