import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { randomUUID } from "crypto";
import { db, pool } from "@/lib/db";
import { auditLogs, productReviews, productVariants, users } from "@/db/schema";
import { createSession } from "@/lib/auth/sessions";
import { hashPassword } from "@/lib/auth/password";
import { seed } from "../../scripts/seed";
import { POST as createP } from "@/app/api/admin/products/route";
import { POST as createCat } from "@/app/api/admin/categories/route";
import { POST as addItemRoute } from "@/app/api/cart/items/route";
import { POST as checkout } from "@/app/api/checkout/route";
import { POST as statusRoute } from "@/app/api/admin/orders/[orderNumber]/status/route";
import { POST as reviewRoute } from "@/app/api/reviews/route";
import { PATCH as hideRoute } from "@/app/api/admin/reviews/[id]/route";
import { listProducts } from "@/lib/catalog/queries";
import { displayName, ratingSummaries, visibleReviews } from "@/lib/reviews/service";
import { ALL_PERMISSIONS } from "@/lib/permissions";

const HOST = "localhost:3000";
let owner = "", catId = "", ipN = 0, n = 0;
const uniq = () => `${Date.now().toString(36)}${++n}`;
const req = (method: string, p: string, body?: unknown, cookie?: string) =>
  new Request(`http://${HOST}${p}`, { method, headers: { "content-type": "application/json", host: HOST, origin: `http://${HOST}`, "x-forwarded-for": `10.4.0.${++ipN}`, ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
const onCtx = (orderNumber: string) => ({ params: Promise.resolve({ orderNumber }) });
const idCtx = (id: string) => ({ params: Promise.resolve({ id }) });
const cookiesOf = (res: Response) => (res.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).filter((c) => !c.endsWith("="));
async function mkUser(role: "STAFF" | "CUSTOMER", perms: string[] = [], name = "Ali Khan") {
  const [u] = await db.insert(users).values({ role, name, email: `rv${uniq()}@x.com`, passwordHash: await hashPassword("password123"), permissions: perms }).returning();
  return { id: u.id, cookie: `ls_session=${(await createSession(u.id)).token}` };
}
async function product(variants: Record<string, unknown>[] = [{ sku: "RV-" + uniq(), label: "std", price: 500, stock: 10 }]) {
  const r = await (await createP(req("POST", "/api/admin/products", { name: "Rv " + uniq(), categoryId: catId, status: "ACTIVE", variants }, owner))).json();
  return r.id as string;
}
/** An order of this product for this customer, optionally delivered. */
async function buy(productId: string, user: { cookie: string }, deliver: boolean) {
  const v = (await db.select().from(productVariants).where(eq(productVariants.productId, productId)))[0];
  await addItemRoute(req("POST", "/api/cart/items", { variantId: v.id, quantity: 1 }, user.cookie));
  const co = await (await checkout(req("POST", "/api/checkout", { idempotencyKey: randomUUID(), name: "Ali", mobile: "03001234567", province: "Punjab", city: "Lahore", area: "G", line1: "12 Main Blvd", paymentMethod: "COD" }, user.cookie))).json() as { orderNumber: string };
  if (deliver) {
    for (const to of ["CONFIRMED", "PROCESSING", "PACKED"]) await statusRoute(req("POST", "/x", { to }, owner), onCtx(co.orderNumber));
    await statusRoute(req("POST", "/x", { to: "SHIPPED", courier: "TCS", trackingNumber: "T" + uniq() }, owner), onCtx(co.orderNumber));
    await statusRoute(req("POST", "/x", { to: "DELIVERED" }, owner), onCtx(co.orderNumber));
  }
  return co.orderNumber;
}
const review = (cookie: string | undefined, body: Record<string, unknown>) => reviewRoute(req("POST", "/api/reviews", body, cookie));

beforeAll(async () => {
  await db.execute(sql`DELETE FROM rate_limit_buckets`);
  await seed(process.env.DATABASE_URL!);
  const [o] = await db.insert(users).values({ role: "OWNER", name: "O", email: `o${uniq()}@x.com`, passwordHash: await hashPassword("password123") }).returning();
  owner = `ls_session=${(await createSession(o.id)).token}`;
  catId = (await (await createCat(req("POST", "/api/admin/categories", { name: "Rv cat " + uniq() }, owner))).json()).id;
});
beforeEach(async () => { await db.execute(sql`DELETE FROM rate_limit_buckets`); });
afterAll(() => pool.end());

describe("customer reviews", () => {
  it("only signed-in customers who received the product can review it", async () => {
    const pid = await product();
    const buyer = await mkUser("CUSTOMER"), pending = await mkUser("CUSTOMER"), stranger = await mkUser("CUSTOMER");
    await buy(pid, buyer, true);
    await buy(pid, pending, false); // ordered, not delivered yet
    const body = { productId: pid, rating: 5, title: "Great", body: "Very bright and good value" };
    expect((await review(undefined, body)).status).toBe(401);
    expect((await review(owner, body)).status).toBe(403);
    expect((await review(stranger.cookie, body)).status).toBe(403);
    expect((await review(pending.cookie, body)).status).toBe(403);
    expect((await review(buyer.cookie, body)).status).toBe(201);
  });
  it("validates rating and text, and a product that does not exist", async () => {
    const pid = await product(); const b = await mkUser("CUSTOMER"); await buy(pid, b, true);
    for (const bad of [{ rating: 0 }, { rating: 6 }, { rating: 4.5 }, { body: "hi" }, { body: "x".repeat(2001) }]) expect((await review(b.cookie, { productId: pid, rating: 5, body: "Works well for me", ...bad })).status).toBe(400);
    expect((await review(b.cookie, { productId: randomUUID(), rating: 5, body: "Works well for me" })).status).toBe(404);
  });
  it("one review per customer per product: posting again replaces it; average and count follow", async () => {
    const pid = await product();
    const a = await mkUser("CUSTOMER"), b = await mkUser("CUSTOMER", [], "Sara Ahmed");
    await buy(pid, a, true); await buy(pid, b, true);
    await review(a.cookie, { productId: pid, rating: 5, body: "Excellent product" });
    await review(b.cookie, { productId: pid, rating: 2, body: "Not as bright as I hoped" });
    expect((await ratingSummaries([pid])).get(pid)).toEqual({ avg: 3.5, count: 2 });
    await review(a.cookie, { productId: pid, rating: 3, title: "Changed my mind", body: "It is okay after a month" });
    expect((await ratingSummaries([pid])).get(pid)).toEqual({ avg: 2.5, count: 2 });
    expect(await db.select().from(productReviews).where(eq(productReviews.productId, pid))).toHaveLength(2);
    const shown = await visibleReviews(pid);
    expect(shown.map((r) => r.name).sort()).toEqual(["Ali K.", "Sara A."]); // never a full name
  });
  it("review text is stored as plain text for display (no markup is trusted)", async () => {
    const pid = await product(); const b = await mkUser("CUSTOMER"); await buy(pid, b, true);
    await review(b.cookie, { productId: pid, rating: 4, body: "<script>alert(1)</script> fine" });
    expect((await visibleReviews(pid))[0].body).toBe("<script>alert(1)</script> fine"); // React escapes it on render
  });
});

describe("hiding reviews", () => {
  it("Owner and staff with the permission can hide and unhide; others cannot; changes are audited", async () => {
    const pid = await product(); const b = await mkUser("CUSTOMER"); await buy(pid, b, true);
    await review(b.cookie, { productId: pid, rating: 1, body: "Terrible, contact me on 0300..." });
    const [r] = await db.select().from(productReviews).where(eq(productReviews.productId, pid));
    const mod = await mkUser("STAFF", ["reviews.moderate"]), plain = await mkUser("STAFF", ["orders.view", "products.view"]);
    const hide = (cookie: string | undefined, hidden: boolean, reason?: string) => hideRoute(req("PATCH", "/x", { hidden, reason }, cookie), idCtx(r.id));
    expect((await hide(undefined, true)).status).toBe(401);
    expect((await hide(b.cookie, true)).status).toBe(403);
    expect((await hide(plain.cookie, true)).status).toBe(403);
    expect((await hide(mod.cookie, true, "contains a phone number")).status).toBe(200);
    expect(await visibleReviews(pid)).toHaveLength(0);
    expect((await ratingSummaries([pid])).get(pid)).toBeUndefined(); // hidden reviews do not count
    expect((await db.select().from(productReviews).where(eq(productReviews.id, r.id)))[0]).toMatchObject({ isHidden: true, hiddenReason: "contains a phone number", hiddenById: mod.id });
    expect((await hide(owner, false)).status).toBe(200);
    expect(await visibleReviews(pid)).toHaveLength(1);
    expect((await db.select().from(productReviews).where(eq(productReviews.id, r.id)))[0]).toMatchObject({ isHidden: false, hiddenReason: null, hiddenById: null });
    const logs = await db.select().from(auditLogs).where(eq(auditLogs.entityId, r.id));
    expect(logs.map((l) => l.action).sort()).toEqual(["review.hide", "review.unhide"]);
    expect((await hideRoute(req("PATCH", "/x", { hidden: true }, owner), idCtx(randomUUID()))).status).toBe(404);
    expect((await hideRoute(req("PATCH", "/x", { hidden: "yes" }, owner), idCtx(r.id))).status).toBe(400);
  });
  it("editing a hidden review does not make it visible again", async () => {
    const pid = await product(); const b = await mkUser("CUSTOMER"); await buy(pid, b, true);
    await review(b.cookie, { productId: pid, rating: 1, body: "Rude words here" });
    const [r] = await db.select().from(productReviews).where(eq(productReviews.productId, pid));
    await hideRoute(req("PATCH", "/x", { hidden: true }, owner), idCtx(r.id));
    await review(b.cookie, { productId: pid, rating: 2, body: "Politer words now" });
    expect(await visibleReviews(pid)).toHaveLength(0);
  });
  it("the permission exists for the Owner's staff screen", () => { expect(ALL_PERMISSIONS).toContain("reviews.moderate"); });
  it("display names are shortened", () => { expect(displayName("  ali  ")).toBe("ali"); expect(displayName("Muhammad Ali Raza")).toBe("Muhammad R."); });
});

describe("sale items and tile data", () => {
  it("onSale lists only products with a variant on sale, and tiles carry variants and rating", async () => {
    const plain = await product();
    const sale = await product([{ sku: "S1-" + uniq(), label: "9W", price: 500, salePrice: 400, stock: 5 }, { sku: "S2-" + uniq(), label: "12W", price: 700, stock: 0 }]);
    const only = await listProducts({ onSale: true, pageSize: 60 });
    expect(only.items.some((p) => p.id === sale)).toBe(true);
    expect(only.items.some((p) => p.id === plain)).toBe(false);
    expect(only.items.every((p) => p.onSale)).toBe(true);
    const tile = (await listProducts({ productIds: [sale] })).items[0];
    expect(tile.variants.map((v) => v.label).sort()).toEqual(["12W", "9W"]);
    expect(tile.variants.find((v) => v.label === "12W")!.stock).toBe(0);
    expect(tile.rating).toBeNull();
  });
});
