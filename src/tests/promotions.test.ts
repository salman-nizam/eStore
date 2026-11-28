import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { randomUUID } from "crypto";
import { db, pool } from "@/lib/db";
import { categories, coupons, orders, productVariants, users } from "@/db/schema";
import { createSession } from "@/lib/auth/sessions";
import { hashPassword } from "@/lib/auth/password";
import { seed } from "../../scripts/seed";
import { POST as createP } from "@/app/api/admin/products/route";
import { POST as createCat } from "@/app/api/admin/categories/route";
import { PUT as putStore } from "@/app/api/admin/store/route";
import { POST as addItemRoute } from "@/app/api/cart/items/route";
import { POST as checkout } from "@/app/api/checkout/route";
import { POST as quote } from "@/app/api/checkout/quote/route";
import { POST as cancel } from "@/app/api/orders/[orderNumber]/cancel/route";
import { GET as listPromos, POST as createPromo } from "@/app/api/admin/promotions/route";
import { PUT as updatePromo } from "@/app/api/admin/promotions/[id]/route";
import { GET as getBanner, PUT as putBanner } from "@/app/api/admin/banner/route";
import { evaluate, best, type Promo } from "@/lib/promotions/pricing";

const HOST = "localhost:3000";
let owner = "", staff = "", catId = "", ipN = 0, n = 0;
const uniq = () => `${Date.now().toString(36)}${++n}`;
const req = (method: string, path: string, body?: unknown, cookie?: string) =>
  new Request(`http://${HOST}${path}`, { method, headers: { "content-type": "application/json", host: HOST, origin: `http://${HOST}`, "x-forwarded-for": `10.8.0.${++ipN}`, ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
const cookiesOf = (res: Response) => (res.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).filter((c) => !c.endsWith("="));
async function variant(price: number, stock = 20) {
  const res = await createP(req("POST", "/api/admin/products", { name: "Pr " + uniq(), categoryId: catId, status: "ACTIVE", variants: [{ sku: "P-" + uniq(), label: "std", price, stock }] }, owner));
  const { id } = await res.json();
  return (await db.select().from(productVariants).where(eq(productVariants.productId, id)))[0];
}
async function cart(id: string, q: number) {
  const res = await addItemRoute(req("POST", "/api/cart/items", { variantId: id, quantity: q }));
  return cookiesOf(res).find((c) => c.startsWith("ls_cart="))!;
}
const details = (over: Record<string, unknown> = {}) => ({ idempotencyKey: randomUUID(), name: "Ali", mobile: "0300-1234567", email: "", province: "Punjab", city: "Lahore", area: "Gulberg", line1: "12 Main Boulevard", paymentMethod: "COD", ...over });
const place = (body: unknown, cookie: string) => checkout(req("POST", "/api/checkout", body, cookie));
const mk = async (over: Record<string, unknown>) => {
  const res = await createPromo(req("POST", "/api/admin/promotions", { name: "Offer " + uniq(), code: "C" + uniq(), type: "PERCENT", value: 10, minOrderAmount: 0, ...over }, owner));
  return { res, body: await res.json() };
};
const used = async (id: string) => (await db.select().from(coupons).where(eq(coupons.id, id)))[0].usedCount;
const order = async (num: string) => (await db.select().from(orders).where(eq(orders.orderNumber, num)))[0];

beforeAll(async () => {
  await db.execute(sql`DELETE FROM rate_limit_buckets`);
  await seed(process.env.DATABASE_URL!);
  const mkU = async (role: "OWNER" | "STAFF") => { const [u] = await db.insert(users).values({ role, name: role, email: `pr${uniq()}@x.com`, passwordHash: await hashPassword("password123") }).returning(); return `ls_session=${(await createSession(u.id)).token}`; };
  owner = await mkU("OWNER"); staff = await mkU("STAFF");
  catId = (await (await createCat(req("POST", "/api/admin/categories", { name: "Pr cat " + uniq() }, owner))).json()).id;
  await putStore(req("PUT", "/api/admin/store", { name: "T", shipping: { flatRate: 250, freeThreshold: null }, bank: { bankName: "", accountTitle: "", accountNumber: "", iban: "", instructions: "" }, payments: { cod: true, bankTransfer: false } }, owner));
  await db.execute(sql`UPDATE coupons SET is_active = false`); // earlier data must not interfere
});
afterAll(async () => { await db.execute(sql`UPDATE coupons SET is_active = false`); await db.execute(sql`DELETE FROM store_settings WHERE key = 'banner.config'`); await pool.end(); });

const base: Promo = { id: "x", name: "x", code: "X", type: "PERCENT", value: 30, minOrderAmount: 3000, maxDiscount: null, freeShipping: true, autoApply: true, usageLimit: null, usedCount: 0, startsAt: null, endsAt: null, isActive: true };

describe("promotion rules (pure)", () => {
  it("30% off orders above 3000 with free shipping", () => {
    expect(evaluate(base, 4000, 250)).toEqual({ ok: true, discount: 1200, freeShipping: true, saving: 1450 });
    expect(evaluate(base, 2999, 250)).toEqual({ ok: false, reason: "minimum", shortBy: 1 });
  });
  it("rounds down, honours the cap, and never exceeds the subtotal", () => {
    expect(evaluate({ ...base, value: 33, minOrderAmount: 0, freeShipping: false }, 1001, 0)).toMatchObject({ discount: 330 });
    expect(evaluate({ ...base, maxDiscount: 500 }, 4000, 0)).toMatchObject({ discount: 500 });
    expect(evaluate({ ...base, type: "FIXED", value: 9999, minOrderAmount: 0 }, 800, 0)).toMatchObject({ discount: 800 });
  });
  it("respects dates, activity and usage limits", () => {
    const now = new Date("2026-06-15T00:00:00Z");
    expect(evaluate({ ...base, startsAt: new Date("2026-07-01") }, 4000, 0, now)).toMatchObject({ reason: "not_started" });
    expect(evaluate({ ...base, endsAt: new Date("2026-06-01") }, 4000, 0, now)).toMatchObject({ reason: "expired" });
    expect(evaluate({ ...base, isActive: false }, 4000, 0, now)).toMatchObject({ reason: "inactive" });
    expect(evaluate({ ...base, usageLimit: 5, usedCount: 5 }, 4000, 0, now)).toMatchObject({ reason: "used_up" });
  });
  it("best() picks the biggest saving and ignores offers that save nothing", () => {
    const a = { ...base, id: "a", value: 10 }, b = { ...base, id: "b", value: 20 };
    expect(best([a, b], 4000, 250)?.promo.id).toBe("b");
    expect(best([{ ...base, type: "FREE_SHIPPING" as const, freeShipping: true, minOrderAmount: 0 }], 4000, 0)).toBeNull();
  });
});

describe("admin offers", () => {
  it("is Owner only", async () => {
    expect((await listPromos(req("GET", "/api/admin/promotions", undefined, staff))).status).toBe(403);
    expect((await createPromo(req("POST", "/api/admin/promotions", { name: "n", code: "ZZ1", type: "PERCENT", value: 5 }, staff))).status).toBe(403);
    expect((await listPromos(req("GET", "/api/admin/promotions"))).status).toBe(401);
  });
  it("validates input", async () => {
    expect((await mk({ value: 150 })).res.status).toBe(400);
    expect((await mk({ code: null, autoApply: false })).res.status).toBe(400);
    expect((await mk({ type: "FIXED", value: 0 })).res.status).toBe(400);
    expect((await mk({ startsAt: "2026-07-02", endsAt: "2026-07-01" })).res.status).toBe(400);
  });
  it("creates, rejects duplicate codes (any case), and updates", async () => {
    const code = "DUP" + uniq();
    const a = await mk({ code: code.toLowerCase() });
    expect(a.res.status).toBe(201);
    expect(a.body.promotion.code).toBe(code.toUpperCase());
    expect((await mk({ code })).res.status).toBe(409);
    const up = await updatePromo(req("PUT", `/api/admin/promotions/${a.body.promotion.id}`, { name: "Renamed", code, type: "FIXED", value: 100, isActive: false }, owner), { params: Promise.resolve({ id: a.body.promotion.id }) });
    expect(up.status).toBe(200);
    expect((await up.json()).promotion).toMatchObject({ name: "Renamed", type: "FIXED", isActive: false });
    const [audit] = (await db.execute(sql`SELECT count(*)::int AS c FROM audit_logs WHERE entity='coupon' AND entity_id=${a.body.promotion.id}`)).rows as { c: number }[];
    expect(audit.c).toBe(2);
  });
});

describe("applying offers at checkout", () => {
  it("a code takes money off and the order records it; total matches", async () => {
    const m = await mk({ code: "SAVE" + uniq(), value: 20, minOrderAmount: 1000 });
    const v = await variant(1000), c = await cart(v.id, 3); // 3000
    const q = await quote(req("POST", "/api/checkout/quote", { province: "Punjab", couponCode: m.body.promotion.code.toLowerCase() }, c));
    expect(await q.json()).toMatchObject({ subtotal: 3000, discount: 600, shipping: 250, total: 2650 });
    const res = await place(details({ couponCode: m.body.promotion.code }), c);
    expect(res.status).toBe(201);
    const o = await order((await res.json()).orderNumber);
    expect(o).toMatchObject({ subtotal: 3000, discountTotal: 600, shippingTotal: 250, total: 2650, couponId: m.body.promotion.id });
    expect(await used(m.body.promotion.id)).toBe(1);
  });
  it("browser-sent prices cannot change anything; a wrong code is refused and nothing is taken", async () => {
    const v = await variant(1000), c = await cart(v.id, 1);
    const res = await place(details({ couponCode: "NOPE" + uniq(), discount: 999, total: 1 }), c);
    expect(res.status).toBe(400);
    expect((await res.json()).fields.couponCode).toBeTruthy();
    expect((await db.select().from(productVariants).where(eq(productVariants.id, v.id)))[0].stock).toBe(20);
  });
  it("below the minimum the code is refused with the shortfall", async () => {
    const m = await mk({ code: "MIN" + uniq(), minOrderAmount: 5000 });
    const v = await variant(1000), c = await cart(v.id, 2);
    const q = await (await quote(req("POST", "/api/checkout/quote", { province: "Punjab", couponCode: m.body.promotion.code }, c))).json();
    expect(q.discount).toBe(0);
    expect(q.message).toMatch(/3,000/);
    expect((await place(details({ couponCode: m.body.promotion.code }), c)).status).toBe(400);
  });
  it("automatic offer: 30% off above 3000 with free delivery, no code needed", async () => {
    const m = await mk({ code: null, autoApply: true, type: "PERCENT", value: 30, minOrderAmount: 3000, freeShipping: true });
    const v = await variant(2000), c = await cart(v.id, 2); // 4000
    const res = await place(details(), c);
    expect(res.status).toBe(201);
    expect(await order((await res.json()).orderNumber)).toMatchObject({ subtotal: 4000, discountTotal: 1200, shippingTotal: 0, total: 2800, couponId: m.body.promotion.id });
    const small = await cart((await variant(500)).id, 1);
    expect((await (await quote(req("POST", "/api/checkout/quote", { province: "Punjab" }, small))).json())).toMatchObject({ discount: 0, shipping: 250, total: 750, offer: null });
    await updatePromo(req("PUT", `/api/admin/promotions/${m.body.promotion.id}`, { name: "x", code: null, autoApply: true, type: "PERCENT", value: 30, isActive: false }, owner), { params: Promise.resolve({ id: m.body.promotion.id }) });
  });
  it("free-delivery-only offer", async () => {
    const m = await mk({ code: "SHIP" + uniq(), type: "FREE_SHIPPING", value: 0 });
    const v = await variant(900), c = await cart(v.id, 1);
    const o = await order((await (await place(details({ couponCode: m.body.promotion.code }), c)).json()).orderNumber);
    expect(o).toMatchObject({ discountTotal: 0, shippingTotal: 0, total: 900 });
  });
  it("only the best offer applies, even when the customer typed a smaller code", async () => {
    const auto = await mk({ code: null, autoApply: true, value: 50, minOrderAmount: 0 });
    const small = await mk({ code: "SM" + uniq(), value: 5 });
    const v = await variant(1000), c = await cart(v.id, 1);
    const q = await (await quote(req("POST", "/api/checkout/quote", { province: "Punjab", couponCode: small.body.promotion.code }, c))).json();
    expect(q.discount).toBe(500);
    expect(q.message).toMatch(/better offer/);
    await updatePromo(req("PUT", `/api/admin/promotions/${auto.body.promotion.id}`, { name: "x", code: null, autoApply: true, type: "PERCENT", value: 50, isActive: false }, owner), { params: Promise.resolve({ id: auto.body.promotion.id }) });
  });
  it("usage limit holds under concurrent checkouts: never more than the limit", async () => {
    const m = await mk({ code: "ONE" + uniq(), usageLimit: 1, value: 10 });
    const v = await variant(1000);
    const carts = await Promise.all([cart(v.id, 1), cart(v.id, 1), cart(v.id, 1)]);
    const results = await Promise.all(carts.map((c) => place(details({ couponCode: m.body.promotion.code }), c)));
    const codes = results.map((r) => r.status).sort();
    expect(codes.filter((s) => s === 201)).toHaveLength(1);
    expect(await used(m.body.promotion.id)).toBe(1);
  });
  it("a failed checkout does not consume a use; cancelling gives the use back", async () => {
    const m = await mk({ code: "BACK" + uniq(), usageLimit: 5, value: 10 });
    const scarce = await variant(1000, 1);
    const c = await cart(scarce.id, 1);
    await db.update(productVariants).set({ stock: 0 }).where(eq(productVariants.id, scarce.id));
    expect((await place(details({ couponCode: m.body.promotion.code }), c)).status).toBeGreaterThanOrEqual(400);
    expect(await used(m.body.promotion.id)).toBe(0);
    const v = await variant(1000), c2 = await cart(v.id, 1);
    const num = (await (await place(details({ couponCode: m.body.promotion.code }), c2)).json());
    expect(await used(m.body.promotion.id)).toBe(1);
    const cx = await cancel(req("POST", `/api/orders/${num.orderNumber}/cancel`, { key: num.key }, c2), { params: Promise.resolve({ orderNumber: num.orderNumber }) });
    expect(cx.status).toBeLessThan(300);
    expect(await used(m.body.promotion.id)).toBe(0);
  });
  it("replaying the same idempotency key does not use the offer twice", async () => {
    const m = await mk({ code: "IDEM" + uniq(), usageLimit: 5, value: 10 });
    const v = await variant(1000), c = await cart(v.id, 1);
    const body = details({ couponCode: m.body.promotion.code });
    expect((await place(body, c)).status).toBe(201);
    expect((await place(body, c)).status).toBe(200);
    expect(await used(m.body.promotion.id)).toBe(1);
  });
  it("inactive and expired offers do nothing", async () => {
    const off = await mk({ code: "OFF" + uniq(), isActive: false });
    const old = await mk({ code: "OLD" + uniq(), startsAt: "2020-01-01", endsAt: "2020-01-31" });
    const v = await variant(1000), c = await cart(v.id, 1);
    for (const m of [off, old]) expect((await place(details({ couponCode: m.body.promotion.code }), c)).status).toBe(400);
  });
});

describe("header banner", () => {
  const put = (body: unknown, cookie = owner) => putBanner(req("PUT", "/api/admin/banner", body, cookie));
  it("Owner saves it; staff cannot; links must be safe; limits apply", async () => {
    const one = { text: "Sale", linkUrl: "", active: true };
    expect((await put({ enabled: true, items: [one] }, staff)).status).toBe(403);
    expect((await put({ enabled: true, items: [{ ...one, linkUrl: "javascript:alert(1)" }] })).status).toBe(400);
    expect((await put({ enabled: true, items: [{ ...one, linkUrl: "//evil.example" }] })).status).toBe(400);
    expect((await put({ enabled: true, items: [{ ...one, text: "" }] })).status).toBe(400);
    expect((await put({ enabled: true, items: [] })).status).toBe(400); // on, but nothing to show
    expect((await put({ enabled: true, items: [{ ...one, active: false }] })).status).toBe(400);
    expect((await put({ enabled: true, items: Array.from({ length: 11 }, () => one) })).status).toBe(400);
    expect((await put({ enabled: false, items: [] })).status).toBe(200); // switching it off with no messages is fine
  });
  it("saves several messages in order and reports which are live", async () => {
    const items = [{ text: "30% off above Rs. 3,000", linkUrl: "/sale", active: true }, { text: "Free delivery in Lahore", linkUrl: "", active: false }, { text: "New LED panels", linkUrl: "https://example.com/x", active: true }];
    const ok = await put({ enabled: true, items });
    expect(ok.status).toBe(200);
    const got = await (await getBanner(req("GET", "/api/admin/banner", undefined, owner))).json();
    expect(got.items.map((i: { text: string }) => i.text)).toEqual(items.map((i) => i.text));
    const { liveBannerItems } = await import("@/lib/promotions/service");
    expect(liveBannerItems(got).map((i) => i.text)).toEqual(["30% off above Rs. 3,000", "New LED panels"]);
    expect(liveBannerItems({ ...got, enabled: false })).toEqual([]);
  });
  it("a banner saved by the first version (single text) still shows as one message", async () => {
    await db.execute(sql`INSERT INTO store_settings (key, value) VALUES ('banner.config', ${JSON.stringify({ enabled: true, text: "Old banner", linkUrl: "/sale" })}::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`);
    const got = await (await getBanner(req("GET", "/api/admin/banner", undefined, owner))).json();
    expect(got).toEqual({ enabled: true, items: [{ text: "Old banner", linkUrl: "/sale", active: true }] });
  });
});
