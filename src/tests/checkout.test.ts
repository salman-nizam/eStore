import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { randomUUID } from "crypto";
import { db, pool } from "@/lib/db";
import { cartItems, categories, inventoryTransactions, orders, productVariants, users } from "@/db/schema";
import { createSession } from "@/lib/auth/sessions";
import { hashPassword } from "@/lib/auth/password";
import { seed } from "../../scripts/seed";
import { POST as createP } from "@/app/api/admin/products/route";
import { POST as createCat } from "@/app/api/admin/categories/route";
import { PUT as putCfg } from "@/app/api/admin/storefront/route";
import { GET as getStore, PUT as putStore } from "@/app/api/admin/store/route";
import { POST as addItemRoute } from "@/app/api/cart/items/route";
import { GET as getCart } from "@/app/api/cart/route";
import { POST as checkout } from "@/app/api/checkout/route";
import { POST as cancel } from "@/app/api/orders/[orderNumber]/cancel/route";
import { getOrderFor } from "@/lib/checkout/service";
import { shippingFor, embeddedTax, totalsFor } from "@/lib/checkout/quote";

const HOST = "localhost:3000";
let owner = "", staff = "", catId = "", ipN = 0, n = 0;
const uniq = () => `${Date.now().toString(36)}${++n}`;
const req = (method: string, path: string, body?: unknown, cookie?: string) =>
  new Request(`http://${HOST}${path}`, { method, headers: { "content-type": "application/json", host: HOST, origin: `http://${HOST}`, "x-forwarded-for": `10.9.0.${++ipN}`, ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
const cookiesOf = (res: Response) => (res.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).filter((c) => !c.endsWith("="));
const ctxO = (orderNumber: string) => ({ params: Promise.resolve({ orderNumber }) });

async function mkProduct(variants: Record<string, unknown>[]) {
  const res = await createP(req("POST", "/api/admin/products", { name: "Co " + uniq(), categoryId: catId, status: "ACTIVE", variants }, owner));
  expect(res.status).toBe(201);
  const { id } = await res.json();
  return (await db.select().from(productVariants).where(eq(productVariants.productId, id)))[0];
}
const v1 = (over: Record<string, unknown> = {}) => ({ sku: "K-" + uniq(), label: "std", price: 500, stock: 10, ...over });
async function guestCart(items: [string, number][]) {
  let cookie = "";
  for (const [id, q] of items) {
    const res = await addItemRoute(req("POST", "/api/cart/items", { variantId: id, quantity: q }, cookie || undefined));
    expect(res.status).toBe(201);
    cookie = cookie || cookiesOf(res).find((c) => c.startsWith("ls_cart="))!;
  }
  return cookie;
}
async function mkUser(role: "CUSTOMER" | "STAFF" = "CUSTOMER") {
  const [u] = await db.insert(users).values({ role, name: "Buyer", email: `co${uniq()}@example.com`, passwordHash: await hashPassword("password123") }).returning();
  return { ...u, cookie: `ls_session=${(await createSession(u.id)).token}` };
}
const details = (over: Record<string, unknown> = {}) => ({ idempotencyKey: randomUUID(), name: "Ali Khan", mobile: "0300-1234567", email: "", province: "Punjab", city: "Lahore", area: "Gulberg", line1: "12 Main Boulevard", paymentMethod: "COD", ...over });
const place = (body: unknown, cookie?: string) => checkout(req("POST", "/api/checkout", body, cookie));
const stockOf = async (id: string) => (await db.select().from(productVariants).where(eq(productVariants.id, id)))[0].stock;
const setStore = (over: Record<string, unknown> = {}) => putStore(req("PUT", "/api/admin/store", { name: "Test Store", shipping: { flatRate: 250, freeThreshold: 3000 }, bank: { bankName: "", accountTitle: "", accountNumber: "", iban: "", instructions: "" }, payments: { cod: true, bankTransfer: false }, ...over }, owner));
const setFeatures = (features: Record<string, boolean>) => putCfg(req("PUT", "/api/admin/storefront", { homeBlocks: { categoryTiles: true, newArrivals: true }, features: { bulkPricing: true, search: true, wishlist: true, guestCheckout: true, ...features } }, owner));

beforeAll(async () => {
  await db.execute(sql`DELETE FROM rate_limit_buckets`);
  await seed(process.env.DATABASE_URL!);
  const [o] = await db.insert(users).values({ role: "OWNER", name: "O", email: `o${uniq()}@x.com`, passwordHash: await hashPassword("password123") }).returning();
  owner = `ls_session=${(await createSession(o.id)).token}`;
  staff = (await mkUser("STAFF")).cookie;
  catId = (await (await createCat(req("POST", "/api/admin/categories", { name: "Co cat " + uniq() }, owner))).json()).id;
});
beforeEach(async () => { await db.execute(sql`DELETE FROM rate_limit_buckets`); await setFeatures({}); expect((await setStore()).status).toBe(200); });
afterAll(() => pool.end());

describe("quote rules", () => {
  it("charges the flat rate until the free threshold is reached", () => {
    const cfg = { flatRate: 250, freeThreshold: 3000 };
    expect(shippingFor(2999, cfg)).toBe(250);
    expect(shippingFor(3000, cfg)).toBe(0);
    expect(shippingFor(0, cfg)).toBe(0);
    expect(shippingFor(100000, { flatRate: 250, freeThreshold: null })).toBe(250);
    expect(totalsFor(1000, cfg)).toEqual({ subtotal: 1000, discount: 0, shipping: 250, tax: 0, total: 1250 });
  });
  it("treats prices as tax-inclusive: embedded tax is informational", () => {
    expect(embeddedTax(1180, 1800)).toBe(180);
    expect(embeddedTax(1000, null)).toBe(0);
  });
});

describe("province delivery rates", () => {
  const cfg = { flatRate: 250, freeThreshold: 3000, provinceRates: { Sindh: 400, "Islamabad Capital Territory": 0 } };
  it("uses the province's own rate, else the flat rate; 0 means free; the threshold still wins", () => {
    expect(shippingFor(1000, cfg, "Sindh")).toBe(400);
    expect(shippingFor(1000, cfg, "Punjab")).toBe(250);
    expect(shippingFor(1000, cfg, "Islamabad Capital Territory")).toBe(0);
    expect(shippingFor(1000, cfg, "")).toBe(250);
    expect(shippingFor(1000, cfg, null)).toBe(250);
    expect(shippingFor(3000, cfg, "Sindh")).toBe(0);
  });
  it("the server charges the rate for the province in the order, whatever the browser showed", async () => {
    expect((await setStore({ shipping: { flatRate: 250, freeThreshold: 3000, provinceRates: { Sindh: 400, "Islamabad Capital Territory": 0 }, couriers: ["TCS", "Leopards"] } })).status).toBe(200);
    const v = await mkProduct([v1({ price: 1000, stock: 20 })]);
    const mk = async (province: string) => {
      const { orderNumber, key } = await (await place(details({ province, shipping: 1 }), await guestCart([[v.id, 1]]))).json();
      return (await getOrderFor(orderNumber, { user: null, key }))!.order;
    };
    expect(await mk("Sindh")).toMatchObject({ shippingTotal: 400, total: 1400 });
    expect(await mk("Punjab")).toMatchObject({ shippingTotal: 250, total: 1250 });
    expect(await mk("Islamabad Capital Territory")).toMatchObject({ shippingTotal: 0, total: 1000 });
  });
  it("validates rates and couriers", async () => {
    expect((await setStore({ shipping: { flatRate: 250, freeThreshold: null, provinceRates: { Sindh: -5 } } })).status).toBe(400);
    expect((await setStore({ shipping: { flatRate: 250, freeThreshold: null, provinceRates: { Atlantis: 5 } } })).status).toBe(400);
    expect((await setStore({ shipping: { flatRate: 250, freeThreshold: null, couriers: Array.from({ length: 16 }, (_, i) => "C" + i) } })).status).toBe(400);
    const ok = await setStore({ shipping: { flatRate: 250, freeThreshold: null, couriers: [" TCS ", "Leopards"] } });
    expect((await ok.json()).shipping).toMatchObject({ couriers: ["TCS", "Leopards"], provinceRates: {} });
  });
});

describe("store settings", () => {
  it("Owner can rename the store and set shipping; staff cannot", async () => {
    expect((await getStore(req("GET", "/api/admin/store", undefined, staff))).status).toBe(403);
    expect((await putStore(req("PUT", "/api/admin/store", {}, staff))).status).toBe(403);
    const res = await setStore({ name: "Roshni Lights", shipping: { flatRate: 300, freeThreshold: null } });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ name: "Roshni Lights", shipping: { flatRate: 300, freeThreshold: null, configured: true } });
  });
  it("validates input", async () => {
    expect((await setStore({ name: "  " })).status).toBe(400);
    expect((await setStore({ shipping: { flatRate: -1, freeThreshold: null } })).status).toBe(400);
    expect((await setStore({ shipping: { flatRate: 10.5, freeThreshold: null } })).status).toBe(400);
    expect((await setStore({ payments: { cod: false, bankTransfer: false } })).status).toBe(400);
    expect((await setStore({ payments: { cod: true, bankTransfer: true } })).status).toBe(400); // bank details missing
    expect((await setStore({ payments: { cod: true, bankTransfer: true }, bank: { bankName: "HBL", accountTitle: "Shop", accountNumber: "1234", iban: "", instructions: "" } })).status).toBe(200);
  });
});

describe("placing an order", () => {
  it("creates the order from server-side prices, takes stock, writes the ledger and empties the cart", async () => {
    const v = await mkProduct([v1({ price: 700, salePrice: 600, stock: 10 })]);
    const cookie = await guestCart([[v.id, 3]]);
    const res = await place({ ...details(), price: 1, total: 1, shipping: 0 }, cookie); // browser totals ignored
    expect(res.status).toBe(201);
    const { orderNumber, key } = await res.json();
    expect(orderNumber).toMatch(/\S+/);
    const data = (await getOrderFor(orderNumber, { user: null, key }))!;
    expect(data.order).toMatchObject({ subtotal: 1800, shippingTotal: 250, total: 2050, paymentMethod: "COD", status: "PENDING", customerMobile: "03001234567" });
    expect(data.items[0]).toMatchObject({ unitPrice: 600, quantity: 3, lineTotal: 1800 });
    expect(data.payments[0]).toMatchObject({ amount: 2050, status: "PENDING", method: "COD" });
    expect(data.history[0]).toMatchObject({ toStatus: "PENDING" });
    expect(await stockOf(v.id)).toBe(7);
    const [tx] = await db.select().from(inventoryTransactions).where(eq(inventoryTransactions.orderId, data.order.id));
    expect(tx).toMatchObject({ delta: -3, stockAfter: 7, reason: "ORDER_PLACED" });
    expect((await (await getCart(req("GET", "/api/cart", undefined, cookie))).json()).cart.lines).toHaveLength(0);
  });

  it("free delivery at the threshold", async () => {
    const v = await mkProduct([v1({ price: 1000, stock: 10 })]);
    const { orderNumber, key } = await (await place(details(), await guestCart([[v.id, 3]]))).json();
    expect((await getOrderFor(orderNumber, { user: null, key }))!.order).toMatchObject({ shippingTotal: 0, total: 3000 });
  });

  it("is idempotent: the same key returns the same order and takes stock once", async () => {
    const v = await mkProduct([v1({ stock: 10 })]);
    const cookie = await guestCart([[v.id, 2]]);
    const body = details();
    const a = await place(body, cookie);
    const b = await place(body, cookie);
    expect(a.status).toBe(201);
    expect(b.status).toBe(200);
    expect((await a.json()).orderNumber).toBe((await b.json()).orderNumber);
    expect(await stockOf(v.id)).toBe(8);
    expect(await db.select().from(orders).where(eq(orders.idempotencyKey, body.idempotencyKey))).toHaveLength(1);
  });

  it("two simultaneous requests with the same key still make one order", async () => {
    const v = await mkProduct([v1({ stock: 10 })]);
    const cookie = await guestCart([[v.id, 2]]);
    const body = details();
    const [a, b] = await Promise.all([place(body, cookie), place(body, cookie)]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(await stockOf(v.id)).toBe(8);
  });

  it("never oversells: two buyers, one unit left", async () => {
    const v = await mkProduct([v1({ stock: 1 })]);
    const c1 = await guestCart([[v.id, 1]]);
    const c2 = await guestCart([[v.id, 1]]);
    const rs = await Promise.all([place(details(), c1), place(details(), c2)]);
    expect(rs.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await stockOf(v.id)).toBe(0);
  });

  it("refuses when the cart changed since it was filled (stock dropped)", async () => {
    const v = await mkProduct([v1({ stock: 5 })]);
    const cookie = await guestCart([[v.id, 4]]);
    await db.update(productVariants).set({ stock: 2 }).where(eq(productVariants.id, v.id));
    const res = await place(details(), cookie);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/review your cart/i);
    expect(await stockOf(v.id)).toBe(2);
  });

  it("rejects an empty cart, bad details and bad keys", async () => {
    expect((await place(details())).status).toBe(400);
    const v = await mkProduct([v1()]);
    const cookie = await guestCart([[v.id, 1]]);
    const bad = await place(details({ mobile: "123", name: "", province: "" }), cookie);
    expect(bad.status).toBe(400);
    expect(Object.keys((await bad.json()).fields)).toEqual(expect.arrayContaining(["mobile", "name", "province"]));
    expect((await place(details({ idempotencyKey: "abc" }), cookie)).status).toBe(400);
    expect(await stockOf(v.id)).toBe(10);
  });

  it("honours the bulk pricing switch at checkout", async () => {
    const v = await mkProduct([v1({ price: 500, stock: 50, tiers: [{ minQty: 10, price: 400 }] })]);
    const cookie = await guestCart([[v.id, 10]]);
    await setFeatures({ bulkPricing: false });
    const { orderNumber, key } = await (await place(details(), cookie)).json();
    expect((await getOrderFor(orderNumber, { user: null, key }))!.order.subtotal).toBe(5000);
    await setFeatures({ bulkPricing: true });
    const cookie2 = await guestCart([[v.id, 10]]);
    const r2 = await (await place(details(), cookie2)).json();
    expect((await getOrderFor(r2.orderNumber, { user: null, key: r2.key }))!.order.subtotal).toBe(4000);
  });

  it("blocks guests when guest checkout is off, but not signed-in customers", async () => {
    const v = await mkProduct([v1()]);
    await setFeatures({ guestCheckout: false });
    expect((await place(details(), await guestCart([[v.id, 1]]))).status).toBe(401);
    const u = await mkUser();
    await addItemRoute(req("POST", "/api/cart/items", { variantId: v.id, quantity: 1 }, u.cookie));
    expect((await place(details(), u.cookie)).status).toBe(201);
  });

  it("only offers payment methods the Owner enabled", async () => {
    const v = await mkProduct([v1()]);
    const cookie = await guestCart([[v.id, 1]]);
    expect((await place(details({ paymentMethod: "BANK_TRANSFER" }), cookie)).status).toBe(400);
    expect((await place(details({ paymentMethod: "CARD" }), cookie)).status).toBe(400);
    await setStore({ payments: { cod: true, bankTransfer: true }, bank: { bankName: "HBL", accountTitle: "Shop", accountNumber: "1234", iban: "", instructions: "" } });
    const res = await place(details({ paymentMethod: "BANK_TRANSFER" }), cookie);
    expect(res.status).toBe(201);
    const { orderNumber, key } = await res.json();
    const d = (await getOrderFor(orderNumber, { user: null, key }))!;
    expect(d.payments[0]).toMatchObject({ method: "BANK_TRANSFER", status: "PENDING" });
    expect(d.order.paymentStatus).toBe("PENDING");
  });

  it("signed-in orders belong to the customer and can save the address", async () => {
    const v = await mkProduct([v1()]);
    const u = await mkUser();
    await addItemRoute(req("POST", "/api/cart/items", { variantId: v.id, quantity: 1 }, u.cookie));
    const res = await place(details({ saveAddress: true }), u.cookie);
    const { orderNumber } = await res.json();
    expect(await getOrderFor(orderNumber, { user: null, key: null })).toBeNull();
    expect(await getOrderFor(orderNumber, { user: { id: u.id } as never, key: null })).not.toBeNull();
    expect(await getOrderFor(orderNumber, { user: { id: randomUUID() } as never, key: "wrong" })).toBeNull();
    const rows = await db.execute(sql`select count(*)::int as n from addresses where user_id = ${u.id}`);
    expect(rows.rows[0]).toMatchObject({ n: 1 });
  });

  it("owner and staff accounts cannot use the cart or place orders", async () => {
    const v = await mkProduct([v1()]);
    for (const c of [owner, staff]) {
      expect((await addItemRoute(req("POST", "/api/cart/items", { variantId: v.id, quantity: 1 }, c))).status).toBe(403);
      expect((await getCart(req("GET", "/api/cart", undefined, c))).status).toBe(403);
      expect((await place(details(), c)).status).toBe(403);
    }
  });
});

describe("cancelling", () => {
  async function order(qty = 2) {
    const v = await mkProduct([v1({ stock: 10 })]);
    const res = await place(details(), await guestCart([[v.id, qty]]));
    return { v, ...(await res.json()) } as { v: { id: string }; orderNumber: string; key: string };
  }
  it("returns stock, records the ledger and refuses a second cancel", async () => {
    const o = await order(3);
    expect(await stockOf(o.v.id)).toBe(7);
    const res = await cancel(req("POST", `/api/orders/${o.orderNumber}/cancel`, { key: o.key }), ctxO(o.orderNumber));
    expect(res.status).toBe(200);
    expect(await stockOf(o.v.id)).toBe(10);
    const d = (await getOrderFor(o.orderNumber, "admin"))!;
    expect(d.order.status).toBe("CANCELLED");
    expect(d.history.at(-1)).toMatchObject({ toStatus: "CANCELLED" });
    const ledger = await db.select().from(inventoryTransactions).where(eq(inventoryTransactions.variantId, o.v.id));
    expect(ledger.map((l) => l.reason)).toEqual(expect.arrayContaining(["ORDER_PLACED", "ORDER_CANCELLED"]));
    expect(ledger.find((l) => l.reason === "ORDER_CANCELLED")).toMatchObject({ delta: 3, stockAfter: 10 });
    expect((await cancel(req("POST", `/api/orders/${o.orderNumber}/cancel`, { key: o.key }), ctxO(o.orderNumber))).status).toBe(409);
    expect(await stockOf(o.v.id)).toBe(10);
  });
  it("needs the secret key (or the owning account)", async () => {
    const o = await order();
    expect((await cancel(req("POST", `/api/orders/${o.orderNumber}/cancel`, {}), ctxO(o.orderNumber))).status).toBe(404);
    expect((await cancel(req("POST", `/api/orders/${o.orderNumber}/cancel`, { key: randomUUID() }), ctxO(o.orderNumber))).status).toBe(404);
    expect(await stockOf(o.v.id)).toBe(8);
  });
  it("is refused once the order is no longer pending", async () => {
    const o = await order();
    await db.update(orders).set({ status: "CONFIRMED" }).where(eq(orders.orderNumber, o.orderNumber));
    expect((await cancel(req("POST", `/api/orders/${o.orderNumber}/cancel`, { key: o.key }), ctxO(o.orderNumber))).status).toBe(409);
  });
});
