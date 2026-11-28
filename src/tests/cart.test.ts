import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db, pool } from "@/lib/db";
import { cartItems, carts, categories, productVariants, products, users, wishlistItems } from "@/db/schema";
import { createSession } from "@/lib/auth/sessions";
import { hashPassword } from "@/lib/auth/password";
import { seed } from "../../scripts/seed";
import { POST as createP } from "@/app/api/admin/products/route";
import { POST as createCat } from "@/app/api/admin/categories/route";
import { PUT as putCat } from "@/app/api/admin/categories/[id]/route";
import { PUT as putCfg } from "@/app/api/admin/storefront/route";
import { GET as getCart } from "@/app/api/cart/route";
import { POST as addItemRoute } from "@/app/api/cart/items/route";
import { PATCH as patchItem, DELETE as delItem } from "@/app/api/cart/items/[variantId]/route";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as register } from "@/app/api/auth/register/route";
import { GET as getWish, POST as postWish } from "@/app/api/wishlist/route";
import { DELETE as delWish } from "@/app/api/wishlist/[productId]/route";
import { purgeStaleGuestCarts } from "@/lib/cart/service";
import { getWishlist } from "@/lib/wishlist/service";
import { getStorefrontConfig } from "@/lib/storefront-config";

const HOST = "localhost:3000";
let owner = "", catId = "", ipN = 0, n = 0;
const uniq = () => `${Date.now().toString(36)}${++n}`;
const req = (method: string, path: string, body?: unknown, cookie?: string, extra: Record<string, string> = {}) =>
  new Request(`http://${HOST}${path}`, { method, headers: { "content-type": "application/json", host: HOST, origin: `http://${HOST}`, "x-forwarded-for": `10.7.0.${++ipN}`, ...(cookie ? { cookie } : {}), ...extra }, body: body === undefined ? undefined : JSON.stringify(body) });
const ctxV = (variantId: string) => ({ params: Promise.resolve({ variantId }) });
const ctxP = (productId: string) => ({ params: Promise.resolve({ productId }) });
const cookies = (res: Response) => (res.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).filter((c) => !c.endsWith("="));
const jar = (...parts: (string | undefined)[]) => parts.filter(Boolean).join("; ");

async function mkProduct(variants: Record<string, unknown>[], over: Record<string, unknown> = {}) {
  const res = await createP(req("POST", "/api/admin/products", { name: "Cart " + uniq(), categoryId: catId, status: "ACTIVE", variants, ...over }, owner));
  expect(res.status).toBe(201);
  const { id } = await res.json();
  const vs = await db.select().from(productVariants).where(eq(productVariants.productId, id));
  return { id, variants: vs.sort((a, b) => a.sortOrder - b.sortOrder) };
}
const v1 = (over: Record<string, unknown> = {}) => ({ sku: "C-" + uniq(), label: "std", price: 500, stock: 10, ...over });
const add = (variantId: string, quantity: number, cookie?: string, extra: Record<string, unknown> = {}) => addItemRoute(req("POST", "/api/cart/items", { variantId, quantity, ...extra }, cookie));
const cartOf = async (cookie?: string) => (await (await getCart(req("GET", "/api/cart", undefined, cookie))).json()).cart;

async function mkUser() {
  const email = `cart${uniq()}@example.com`;
  const [u] = await db.insert(users).values({ name: "Cart User", email, passwordHash: await hashPassword("password123") }).returning();
  return { ...u, email, cookie: `ls_session=${(await createSession(u.id)).token}` };
}

beforeAll(async () => {
  await db.execute(sql`DELETE FROM rate_limit_buckets`);
  await seed(process.env.DATABASE_URL!);
  const [o] = await db.insert(users).values({ role: "OWNER", name: "O", email: `o${uniq()}@x.com`, passwordHash: await hashPassword("password123") }).returning();
  owner = `ls_session=${(await createSession(o.id)).token}`;
  catId = (await (await createCat(req("POST", "/api/admin/categories", { name: "Cart cat " + uniq() }, owner))).json()).id;
});
beforeEach(async () => { await db.execute(sql`DELETE FROM rate_limit_buckets`); });
afterAll(() => pool.end());

describe("guest cart", () => {
  it("creates a cart on first add with an HttpOnly cookie, and lists it priced from the database", async () => {
    const p = await mkProduct([v1({ price: 700, salePrice: 600 })]);
    const res = await add(p.variants[0].id, 2, undefined, { price: 1, unitPrice: 1, lineTotal: 1 }); // price from the browser must be ignored
    expect(res.status).toBe(201);
    const sc = (res.headers.getSetCookie?.() ?? []).find((c) => c.startsWith("ls_cart="))!;
    expect(sc).toMatch(/HttpOnly/i);
    const cookie = cookies(res).find((c) => c.startsWith("ls_cart="))!;
    const cart = await cartOf(cookie);
    expect(cart.lines).toHaveLength(1);
    expect(cart.lines[0]).toMatchObject({ quantity: 2, unitPrice: 600, listPrice: 700, lineTotal: 1200 });
    expect(cart).toMatchObject({ subtotal: 1200, itemCount: 2, hasIssues: false });
    const [row] = await db.select().from(carts).where(sql`guest_token is not null order by created_at desc limit 1`);
    expect(row.guestToken).not.toBe(cookie.split("=")[1]); // only a hash is stored
  });

  it("adding the same variant again increases the quantity", async () => {
    const p = await mkProduct([v1()]);
    const first = await add(p.variants[0].id, 1);
    const cookie = cookies(first).find((c) => c.startsWith("ls_cart="))!;
    await add(p.variants[0].id, 3, cookie);
    expect((await cartOf(cookie)).lines[0].quantity).toBe(4);
  });

  it("keeps two guests' carts separate, and an empty cart without a cookie", async () => {
    const p = await mkProduct([v1()]);
    const a = cookies(await add(p.variants[0].id, 1)).find((c) => c.startsWith("ls_cart="))!;
    const b = cookies(await add(p.variants[0].id, 5)).find((c) => c.startsWith("ls_cart="))!;
    expect((await cartOf(a)).itemCount).toBe(1);
    expect((await cartOf(b)).itemCount).toBe(5);
    expect((await cartOf()).lines).toEqual([]);
  });

  it("enforces stock, minimum order, availability and input rules", async () => {
    const p = await mkProduct([v1({ stock: 3 }), v1({ stock: 0 }), v1({ stock: 100, minOrderQty: 10 })]);
    const [a, out, bulk] = p.variants;
    const first = await add(a.id, 2);
    const cookie = cookies(first).find((c) => c.startsWith("ls_cart="))!;
    expect((await add(a.id, 2, cookie)).status).toBe(409); // 2 + 2 > 3
    expect((await add(out.id, 1, cookie)).status).toBe(409);
    expect((await add(bulk.id, 5, cookie)).status).toBe(400); // below minimum
    expect((await add(bulk.id, 10, cookie)).status).toBe(201);
    expect((await add("00000000-0000-4000-8000-000000000000", 1, cookie)).status).toBe(404);
    expect((await addItemRoute(req("POST", "/api/cart/items", { variantId: a.id, quantity: 0 }, cookie))).status).toBe(400);
    expect((await addItemRoute(req("POST", "/api/cart/items", { variantId: a.id, quantity: 1.5 }, cookie))).status).toBe(400);
    expect((await addItemRoute(req("POST", "/api/cart/items", { variantId: "nope", quantity: 1 }, cookie))).status).toBe(400);
  });

  it("refuses draft products, archived products and products in switched-off categories", async () => {
    const draft = await mkProduct([v1()], { status: "DRAFT" });
    expect((await add(draft.variants[0].id, 1)).status).toBe(404);
    const other = (await (await createCat(req("POST", "/api/admin/categories", { name: "Off " + uniq() }, owner))).json()).id;
    const p = await mkProduct([v1()], { categoryId: other });
    await putCat(req("PUT", `/api/admin/categories/${other}`, { name: "x", isActive: false }, owner), { params: Promise.resolve({ id: other }) });
    expect((await add(p.variants[0].id, 1)).status).toBe(404);
  });

  it("updates quantity, removes lines, and reports lines that became unavailable or short of stock", async () => {
    const p = await mkProduct([v1({ stock: 5 }), v1({ stock: 5 })]);
    const cookie = cookies(await add(p.variants[0].id, 2)).find((c) => c.startsWith("ls_cart="))!;
    await add(p.variants[1].id, 1, cookie);
    const patch = (variantId: string, quantity: number) => patchItem(req("PATCH", `/api/cart/items/${variantId}`, { quantity }, cookie), ctxV(variantId));
    expect((await patch(p.variants[0].id, 4)).status).toBe(200);
    expect((await patch(p.variants[0].id, 6)).status).toBe(409);
    expect((await patch(p.variants[0].id, 0)).status).toBe(400);
    expect((await patch(randomUuid(), 1)).status).toBe(404);

    await db.update(productVariants).set({ stock: 2 }).where(eq(productVariants.id, p.variants[0].id)); // stock dropped after adding
    await db.update(productVariants).set({ isActive: false }).where(eq(productVariants.id, p.variants[1].id));
    const cart = await cartOf(cookie);
    const l0 = cart.lines.find((l: { variantId: string }) => l.variantId === p.variants[0].id);
    const l1 = cart.lines.find((l: { variantId: string }) => l.variantId === p.variants[1].id);
    expect(l0.issues).toEqual(["Only 2 available"]);
    expect(l1).toMatchObject({ unavailable: true });
    expect(cart.hasIssues).toBe(true);
    expect(cart.subtotal).toBe(l0.lineTotal); // unavailable lines are not counted

    const del = await delItem(req("DELETE", `/api/cart/items/${p.variants[1].id}`, undefined, cookie), ctxV(p.variants[1].id));
    expect((await del.json()).cart.lines).toHaveLength(1);
  });

  it("rejects cross-site writes", async () => {
    const p = await mkProduct([v1()]);
    const r = await addItemRoute(req("POST", "/api/cart/items", { variantId: p.variants[0].id, quantity: 1 }, undefined, { origin: "https://evil.example" }));
    expect(r.status).toBe(403);
  });
});

const randomUuid = () => "11111111-1111-4111-8111-111111111111";

describe("bulk pricing follows the Owner's switch", () => {
  it("applies tiers when on and ignores them when off", async () => {
    const p = await mkProduct([v1({ price: 500, tiers: [{ minQty: 10, price: 420 }] })]);
    const cookie = cookies(await add(p.variants[0].id, 10)).find((c) => c.startsWith("ls_cart="))!;
    expect((await cartOf(cookie)).lines[0].unitPrice).toBe(420);
    const cfg = await getStorefrontConfig();
    const set = (bulkPricing: boolean) => putCfg(req("PUT", "/api/admin/storefront", { ...cfg, features: { ...cfg.features, bulkPricing } }, owner));
    await set(false);
    expect((await cartOf(cookie)).lines[0].unitPrice).toBe(500);
    await set(true);
    expect((await cartOf(cookie)).lines[0].unitPrice).toBe(420);
  });
});

describe("signed-in carts and merging", () => {
  it("a signed-in cart persists across sessions", async () => {
    const u = await mkUser();
    const p = await mkProduct([v1()]);
    await add(p.variants[0].id, 3, u.cookie);
    const second = `ls_session=${(await createSession(u.id)).token}`;
    expect((await cartOf(second)).itemCount).toBe(3);
  });

  it("merges the guest cart into the account on login, summing quantities and capping at stock", async () => {
    const p = await mkProduct([v1({ stock: 5 }), v1({ stock: 20 })]);
    const email = `merge${uniq()}@example.com`;
    await db.insert(users).values({ name: "M", email, passwordHash: await hashPassword("password123") });
    const [u] = await db.select().from(users).where(eq(users.email, email));
    const mine = `ls_session=${(await createSession(u.id)).token}`;
    await add(p.variants[0].id, 3, mine); // account already has 3 of A

    const guest = cookies(await add(p.variants[0].id, 4)).find((c) => c.startsWith("ls_cart="))!; // guest has 4 of A (+3 = 7 > stock 5)
    await add(p.variants[1].id, 2, guest);
    const res = await login(req("POST", "/api/auth/login", { identifier: email, password: "password123" }, guest));
    expect(res.status).toBe(200);
    expect((res.headers.getSetCookie() ?? []).some((c) => c.startsWith("ls_cart=;") || /ls_cart=;/.test(c) || /ls_cart=.*Max-Age=0/i.test(c))).toBe(true); // guest cookie cleared
    const cart = await cartOf(mine);
    const a = cart.lines.find((l: { variantId: string }) => l.variantId === p.variants[0].id);
    const b = cart.lines.find((l: { variantId: string }) => l.variantId === p.variants[1].id);
    expect(a.quantity).toBe(5); // capped at stock
    expect(b.quantity).toBe(2);
    expect(await db.select().from(carts).where(eq(carts.userId, u.id))).toHaveLength(1);
    expect((await cartOf(guest)).lines).toEqual([]); // guest cart is gone
  });

  it("merges on registration too", async () => {
    const p = await mkProduct([v1()]);
    const guest = cookies(await add(p.variants[0].id, 2)).find((c) => c.startsWith("ls_cart="))!;
    const email = `reg${uniq()}@example.com`;
    const res = await register(req("POST", "/api/auth/register", { name: "R", email, password: "password123" }, guest));
    expect(res.status).toBe(201);
    const session = cookies(res).find((c) => c.startsWith("ls_session="))!;
    expect((await cartOf(session)).itemCount).toBe(2);
  });

  it("a signed-in request that still carries a guest cookie merges it on the fly", async () => {
    const u = await mkUser();
    const p = await mkProduct([v1()]);
    const guest = cookies(await add(p.variants[0].id, 2)).find((c) => c.startsWith("ls_cart="))!;
    expect((await cartOf(jar(u.cookie, guest))).itemCount).toBe(2);
    expect((await cartOf(u.cookie)).itemCount).toBe(2);
  });

  it("the database allows one cart per user", async () => {
    const u = await mkUser();
    await db.insert(carts).values({ userId: u.id });
    await expect(db.insert(carts).values({ userId: u.id })).rejects.toThrow();
  });

  it("two simultaneous adds do not break the unique line or lose quantity", async () => {
    const u = await mkUser();
    const p = await mkProduct([v1({ stock: 50 })]);
    await Promise.all(Array.from({ length: 10 }, () => add(p.variants[0].id, 1, u.cookie)));
    const lines = await db.select().from(cartItems).innerJoin(carts, eq(carts.id, cartItems.cartId)).where(eq(carts.userId, u.id));
    expect(lines).toHaveLength(1);
    expect(lines[0].cart_items.quantity).toBe(10);
  });
});

describe("housekeeping", () => {
  it("purges old guest carts but never user carts", async () => {
    const u = await mkUser();
    const p = await mkProduct([v1()]);
    await add(p.variants[0].id, 1, u.cookie);
    const guest = cookies(await add(p.variants[0].id, 1)).find((c) => c.startsWith("ls_cart="))!;
    await db.execute(sql`UPDATE carts SET updated_at = now() - interval '90 days'`);
    expect(await purgeStaleGuestCarts(60)).toBeGreaterThan(0);
    expect((await cartOf(guest)).lines).toEqual([]);
    expect((await cartOf(u.cookie)).itemCount).toBe(1);
  });
});

describe("wishlist", () => {
  it("needs sign-in, is idempotent, lists, removes, and hides products that disappear", async () => {
    const p = await mkProduct([v1()]);
    expect((await postWish(req("POST", "/api/wishlist", { productId: p.id }))).status).toBe(401);
    const u = await mkUser();
    expect((await postWish(req("POST", "/api/wishlist", { productId: p.id }, u.cookie))).status).toBe(201);
    expect((await postWish(req("POST", "/api/wishlist", { productId: p.id }, u.cookie))).status).toBe(201);
    expect((await (await getWish(req("GET", "/api/wishlist", undefined, u.cookie))).json()).productIds).toEqual([p.id]);
    expect(await db.select().from(wishlistItems).where(eq(wishlistItems.userId, u.id))).toHaveLength(1);
    expect((await getWishlist(u.id)).map((x) => x.id)).toEqual([p.id]);

    await db.update(products).set({ status: "ARCHIVED" }).where(eq(products.id, p.id));
    expect(await getWishlist(u.id)).toEqual([]);
    await db.update(products).set({ status: "ACTIVE" }).where(eq(products.id, p.id));

    expect((await delWish(req("DELETE", `/api/wishlist/${p.id}`, undefined, u.cookie), ctxP(p.id))).status).toBe(200);
    expect((await getWish(req("GET", "/api/wishlist", undefined, u.cookie)).then((r) => r.json())).productIds).toEqual([]);
  });

  it("cannot wishlist a draft product or an unknown id, and is private per customer", async () => {
    const draft = await mkProduct([v1()], { status: "DRAFT" });
    const u = await mkUser();
    expect((await postWish(req("POST", "/api/wishlist", { productId: draft.id }, u.cookie))).status).toBe(404);
    expect((await postWish(req("POST", "/api/wishlist", { productId: "bad" }, u.cookie))).status).toBe(400);
    const p = await mkProduct([v1()]);
    await postWish(req("POST", "/api/wishlist", { productId: p.id }, u.cookie));
    const other = await mkUser();
    expect((await (await getWish(req("GET", "/api/wishlist", undefined, other.cookie))).json()).productIds).toEqual([]);
  });

  it("is switched off by the Owner's Wishlist feature flag", async () => {
    const p = await mkProduct([v1()]);
    const u = await mkUser();
    const cfg = await getStorefrontConfig();
    await putCfg(req("PUT", "/api/admin/storefront", { ...cfg, features: { ...cfg.features, wishlist: false } }, owner));
    expect((await postWish(req("POST", "/api/wishlist", { productId: p.id }, u.cookie))).status).toBe(404);
    await putCfg(req("PUT", "/api/admin/storefront", cfg, owner));
    expect((await postWish(req("POST", "/api/wishlist", { productId: p.id }, u.cookie))).status).toBe(201);
  });
});
void categories;
