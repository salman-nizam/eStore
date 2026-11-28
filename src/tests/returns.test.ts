import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { randomUUID } from "crypto";
import { db, pool } from "@/lib/db";
import { inventoryTransactions, orderItems, orderStatusHistory, orders, productVariants, returnRequests, users } from "@/db/schema";
import { createSession } from "@/lib/auth/sessions";
import { hashPassword } from "@/lib/auth/password";
import { seed } from "../../scripts/seed";
import { POST as createP } from "@/app/api/admin/products/route";
import { POST as createCat } from "@/app/api/admin/categories/route";
import { PUT as putStore } from "@/app/api/admin/store/route";
import { POST as addItemRoute } from "@/app/api/cart/items/route";
import { POST as checkout } from "@/app/api/checkout/route";
import { POST as createStaffRoute } from "@/app/api/admin/staff/route";
import { POST as statusRoute } from "@/app/api/admin/orders/[orderNumber]/status/route";
import { POST as custReturn } from "@/app/api/orders/[orderNumber]/returns/route";
import { POST as custCancel } from "@/app/api/orders/[orderNumber]/returns/[id]/cancel/route";
import { POST as adminAct } from "@/app/api/admin/returns/[id]/route";
import { POST as staffReturn } from "@/app/api/admin/orders/[orderNumber]/returns/route";
import { getOrderFor } from "@/lib/checkout/service";
import { returnOptions } from "@/lib/returns/service";

const HOST = "localhost:3000";
let owner = "", catId = "", ipN = 0, n = 0;
const uniq = () => `${Date.now().toString(36)}${++n}`;
const req = (method: string, p: string, body?: unknown, cookie?: string) =>
  new Request(`http://${HOST}${p}`, { method, headers: { "content-type": "application/json", host: HOST, origin: `http://${HOST}`, "x-forwarded-for": `10.6.0.${++ipN}`, ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
const onCtx = (orderNumber: string) => ({ params: Promise.resolve({ orderNumber }) });
const idCtx = (id: string) => ({ params: Promise.resolve({ id }) });
const cancelCtx = (orderNumber: string, id: string) => ({ params: Promise.resolve({ orderNumber, id }) });
const cookiesOf = (res: Response) => (res.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).filter((c) => !c.endsWith("="));

async function mkStaff(perms: string[]) {
  const res = await createStaffRoute(req("POST", "/api/admin/staff", { name: "S", email: `s${uniq()}@example.com`, password: "a-long-staff-pass-1", permissions: perms }, owner));
  const s = await res.json();
  return `ls_session=${(await createSession(s.id)).token}`;
}
const stockOf = async (id: string) => (await db.select().from(productVariants).where(eq(productVariants.id, id)))[0].stock;
const move = (c: string, on: string, body: Record<string, unknown>) => statusRoute(req("POST", `/api/admin/orders/${on}/status`, body, c), onCtx(on));

/** A delivered COD order (paid on delivery) with one line of `qty`. */
async function delivered(qty = 3, price = 500, method: "COD" = "COD") {
  const res0 = await createP(req("POST", "/api/admin/products", { name: "Rt " + uniq(), categoryId: catId, status: "ACTIVE", variants: [{ sku: "R-" + uniq(), label: "std", price, stock: 20 }] }, owner));
  const { id } = await res0.json();
  const v = (await db.select().from(productVariants).where(eq(productVariants.productId, id)))[0];
  const add = await addItemRoute(req("POST", "/api/cart/items", { variantId: v.id, quantity: qty }));
  const cookie = cookiesOf(add).find((c) => c.startsWith("ls_cart="))!;
  const co = await (await checkout(req("POST", "/api/checkout", { idempotencyKey: randomUUID(), name: "Ali", mobile: "03001234567", province: "Punjab", city: "Lahore", area: "G", line1: "12 Main Blvd", paymentMethod: method }, cookie))).json() as { orderNumber: string; key: string };
  for (const to of ["CONFIRMED", "PROCESSING", "PACKED"]) await move(owner, co.orderNumber, { to });
  await move(owner, co.orderNumber, { to: "SHIPPED", courier: "TCS", trackingNumber: "T" + uniq() });
  await move(owner, co.orderNumber, { to: "DELIVERED" });
  const d = (await getOrderFor(co.orderNumber, "admin"))!;
  return { ...co, v, item: d.items[0], order: d.order };
}
type O = Awaited<ReturnType<typeof delivered>>;
const staffAsk = (o: { orderNumber: string; item: { id: string } }, quantity: number) => staffReturn(req("POST", "/x", { items: [{ orderItemId: o.item.id, quantity }], reason: "OTHER", details: "phoned us" }, owner), onCtx(o.orderNumber));
const ask = (o: { orderNumber: string; key: string }, items: unknown[], reason = "DEFECTIVE", cookie?: string, key: string | null = o.key) =>
  custReturn(req("POST", `/api/orders/${o.orderNumber}/returns`, { items, reason, key }, cookie), onCtx(o.orderNumber));
const act = (c: string, id: string, body: Record<string, unknown>) => adminAct(req("POST", `/api/admin/returns/${id}`, body, c), idCtx(id));
const retOf = async (id: string) => (await db.select().from(returnRequests).where(eq(returnRequests.id, id)))[0];
const setWindow = (days: number) => putStore(req("PUT", "/api/admin/store", { name: "T", shipping: { flatRate: 0, freeThreshold: null }, bank: { bankName: "", accountTitle: "", accountNumber: "", iban: "", instructions: "" }, payments: { cod: true, bankTransfer: false }, returns: { windowDays: days } }, owner));

beforeAll(async () => {
  await db.execute(sql`DELETE FROM rate_limit_buckets`);
  await seed(process.env.DATABASE_URL!);
  const [o] = await db.insert(users).values({ role: "OWNER", name: "O", email: `o${uniq()}@x.com`, passwordHash: await hashPassword("password123") }).returning();
  owner = `ls_session=${(await createSession(o.id)).token}`;
  catId = (await (await createCat(req("POST", "/api/admin/categories", { name: "Rt cat " + uniq() }, owner))).json()).id;
  expect((await setWindow(7)).status).toBe(200);
});
beforeEach(async () => { await db.execute(sql`DELETE FROM rate_limit_buckets`); });
afterAll(() => pool.end());

describe("asking for a return", () => {
  it("works for a delivered order with the order link, and is refused without the right key", async () => {
    const o = await delivered(3);
    expect((await ask(o, [{ orderItemId: o.item.id, quantity: 1 }], "DEFECTIVE", undefined, null)).status).toBe(404);
    expect((await ask(o, [{ orderItemId: o.item.id, quantity: 1 }], "DEFECTIVE", undefined, randomUUID())).status).toBe(404);
    const res = await ask(o, [{ orderItemId: o.item.id, quantity: 1 }]);
    expect(res.status).toBe(201);
    expect(await retOf((await res.json()).id)).toMatchObject({ status: "REQUESTED", initiatedBy: "CUSTOMER", reason: "DEFECTIVE" });
  });
  it("is refused before delivery", async () => {
    const res0 = await createP(req("POST", "/api/admin/products", { name: "Rt " + uniq(), categoryId: catId, status: "ACTIVE", variants: [{ sku: "R-" + uniq(), label: "s", price: 100, stock: 5 }] }, owner));
    const v = (await db.select().from(productVariants).where(eq(productVariants.productId, (await res0.json()).id)))[0];
    const cookie = cookiesOf(await addItemRoute(req("POST", "/api/cart/items", { variantId: v.id, quantity: 1 }))).find((c) => c.startsWith("ls_cart="))!;
    const co = await (await checkout(req("POST", "/api/checkout", { idempotencyKey: randomUUID(), name: "Ali", mobile: "03001234567", province: "Punjab", city: "L", area: "G", line1: "12 Main Blvd", paymentMethod: "COD" }, cookie))).json();
    const d = (await getOrderFor(co.orderNumber, "admin"))!;
    expect((await ask(co, [{ orderItemId: d.items[0].id, quantity: 1 }])).status).toBe(409);
  });
  it("validates items, reason and quantities", async () => {
    const o = await delivered(2);
    expect((await ask(o, [])).status).toBe(400);
    expect((await ask(o, [{ orderItemId: o.item.id, quantity: 0 }])).status).toBe(400);
    expect((await ask(o, [{ orderItemId: o.item.id, quantity: 1 }], "BOGUS")).status).toBe(400);
    expect((await ask(o, [{ orderItemId: o.item.id, quantity: 3 }])).status).toBe(409);
    expect((await ask(o, [{ orderItemId: randomUUID(), quantity: 1 }])).status).toBe(400);
    expect((await ask(o, [{ orderItemId: o.item.id, quantity: 1 }, { orderItemId: o.item.id, quantity: 1 }])).status).toBe(400);
  });
  it("never lets the same units be returned twice; cancelling frees them", async () => {
    const o = await delivered(3);
    const a = await (await ask(o, [{ orderItemId: o.item.id, quantity: 2 }])).json();
    expect((await ask(o, [{ orderItemId: o.item.id, quantity: 1 }])).status).toBe(409); // customers: one return per order
    expect((await staffAsk(o, 2)).status).toBe(409); // the units are held by the first request
    expect((await staffAsk(o, 1)).status).toBe(201);
    expect((await custCancel(req("POST", "/x", { key: o.key }), cancelCtx(o.orderNumber, a.id))).status).toBe(200);
    expect((await staffAsk(o, 2)).status).toBe(201);
    const opts = (await returnOptions(o.order.id))!;
    expect(opts.items[0]).toMatchObject({ ordered: 3, available: 0 });
  });
  it("closes after the return window for customers, but staff can still start one", async () => {
    const o = await delivered(1);
    // history is append-only, so the test lifts the guard just for this one backdating
    await db.execute(sql`ALTER TABLE order_status_history DISABLE TRIGGER USER`);
    await db.update(orderStatusHistory).set({ createdAt: new Date(Date.now() - 10 * 86_400_000) }).where(eq(orderStatusHistory.orderId, o.order.id));
    await db.execute(sql`ALTER TABLE order_status_history ENABLE TRIGGER USER`);
    const late = await ask(o, [{ orderItemId: o.item.id, quantity: 1 }]);
    expect(late.status).toBe(409);
    expect((await late.json()).error).toMatch(/7-day/);
    const reviewer = await mkStaff(["returns.review"]);
    const viewer = await mkStaff(["orders.view"]);
    const body = { items: [{ orderItemId: o.item.id, quantity: 1 }], reason: "OTHER", details: "phoned us" };
    expect((await staffReturn(req("POST", "/x", body, viewer), onCtx(o.orderNumber))).status).toBe(403);
    const res = await staffReturn(req("POST", "/x", body, reviewer), onCtx(o.orderNumber));
    expect(res.status).toBe(201);
    expect(await retOf((await res.json()).id)).toMatchObject({ initiatedBy: "STAFF" });
  });
  it("the window length is an Owner setting with limits", async () => {
    expect((await setWindow(0)).status).toBe(400);
    expect((await setWindow(91)).status).toBe(400);
    expect((await setWindow(14)).status).toBe(200);
    expect((await returnOptions((await delivered(1)).order.id))!.windowDays).toBe(14);
    await setWindow(7);
  });
  it("another customer's account cannot ask for someone else's order", async () => {
    const o = await delivered(1);
    const [c] = await db.insert(users).values({ name: "Other", email: `c${uniq()}@x.com`, passwordHash: "x" }).returning();
    const cookie = `ls_session=${(await createSession(c.id)).token}`;
    expect((await ask(o, [{ orderItemId: o.item.id, quantity: 1 }], "DEFECTIVE", cookie, null)).status).toBe(404);
    const staffCookie = await mkStaff(["returns.review"]);
    expect((await ask(o, [{ orderItemId: o.item.id, quantity: 1 }], "DEFECTIVE", staffCookie)).status).toBe(403);
  });
});

describe("review, receive and refund", () => {
  async function requested(qty = 2, ret = 1, price = 500) {
    const o = await delivered(qty, price);
    const r = await (await ask(o, [{ orderItemId: o.item.id, quantity: ret }])).json();
    return { o, id: r.id as string };
  }
  it("approval and rejection need the review permission; rejection needs a reason; no second decision", async () => {
    const { id } = await requested();
    const viewer = await mkStaff(["orders.view"]);
    const reviewer = await mkStaff(["returns.review"]);
    expect((await act(viewer, id, { action: "approve" })).status).toBe(403);
    expect((await act(reviewer, id, { action: "reject" })).status).toBe(400);
    expect((await act(reviewer, id, { action: "approve", note: "ok" })).status).toBe(200);
    expect((await act(reviewer, id, { action: "reject", note: "late" })).status).toBe(409);
    expect(await retOf(id)).toMatchObject({ status: "APPROVED", staffNote: "ok" });
  });
  it("rejected requests free the units but never touch stock", async () => {
    const { o, id } = await requested(2, 2);
    expect((await act(owner, id, { action: "reject", note: "used product" })).status).toBe(200);
    expect(await stockOf(o.v.id)).toBe(18);
    const again = await ask(o, [{ orderItemId: o.item.id, quantity: 2 }]);
    expect(again.status).toBe(409); // a rejected request still uses up the customer's one return
    expect((await again.json()).error).toMatch(/only once/);
    expect((await returnOptions(o.order.id))!.items[0].available).toBe(2); // but the units are free again for staff
  });
  it("receiving needs approval first; restock writes the ledger, no restock leaves stock alone", async () => {
    const a = await requested(2, 1);
    expect((await act(owner, a.id, { action: "receive", restock: true })).status).toBe(409);
    await act(owner, a.id, { action: "approve" });
    expect(await stockOf(a.o.v.id)).toBe(18);
    expect((await act(owner, a.id, { action: "receive", restock: true })).status).toBe(200);
    expect(await stockOf(a.o.v.id)).toBe(19);
    const led = await db.select().from(inventoryTransactions).where(eq(inventoryTransactions.orderId, a.o.order.id));
    expect(led.find((l) => l.reason === "RETURN_RESTOCK")).toMatchObject({ delta: 1, stockAfter: 19 });
    expect((await act(owner, a.id, { action: "receive", restock: true })).status).toBe(409); // no double restock
    expect(await stockOf(a.o.v.id)).toBe(19);
    const b = await requested(2, 1);
    await act(owner, b.id, { action: "approve" });
    await act(owner, b.id, { action: "receive", restock: false });
    expect(await stockOf(b.o.v.id)).toBe(18);
    expect(await retOf(b.id)).toMatchObject({ status: "RECEIVED", restocked: false });
  });
  it("simultaneous receives restock only once", async () => {
    const a = await requested(2, 2);
    await act(owner, a.id, { action: "approve" });
    const rs = await Promise.all([act(owner, a.id, { action: "receive", restock: true }), act(owner, a.id, { action: "receive", restock: true })]);
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await stockOf(a.o.v.id)).toBe(20);
  });
  it("refund: needs its own permission, a received return, a method, and never more than was paid", async () => {
    const a = await requested(2, 1, 500); // order total = 1000 (flat rate 0)
    const refunder = await mkStaff(["refunds.record"]);
    const reviewer = await mkStaff(["returns.review"]);
    const refund = (c: string, body: Record<string, unknown>) => act(c, a.id, { action: "refund", ...body });
    expect((await refund(owner, { amount: 500, method: "Bank" })).status).toBe(409); // not received yet
    await act(owner, a.id, { action: "approve" });
    await act(owner, a.id, { action: "receive", restock: true });
    expect((await refund(reviewer, { amount: 500, method: "Bank" })).status).toBe(403);
    expect((await refund(refunder, { amount: 500, method: "" })).status).toBe(400);
    expect((await refund(refunder, { amount: 1001, method: "Bank" })).status).toBe(409);
    expect((await refund(refunder, { amount: 500, method: "Bank transfer", reference: "TX1" })).status).toBe(200);
    expect(await retOf(a.id)).toMatchObject({ status: "REFUNDED", refundAmount: 500, refundMethod: "Bank transfer", refundReference: "TX1" });
    const d = (await getOrderFor(a.o.orderNumber, "admin"))!;
    expect(d.order.paymentStatus).toBe("PAID"); // partial refund: the order stays paid
    expect(d.order.status).toBe("DELIVERED");
    expect((await refund(refunder, { amount: 500, method: "Bank" })).status).toBe(409); // already refunded
  });
  it("returning everything and refunding everything closes the order as REFUNDED", async () => {
    const o = await delivered(2, 500);
    const r1 = await (await ask(o, [{ orderItemId: o.item.id, quantity: 1 }])).json();
    const r2 = await (await staffAsk(o, 1)).json();
    for (const id of [r1.id, r2.id]) { await act(owner, id, { action: "approve" }); await act(owner, id, { action: "receive", restock: true }); }
    expect((await getOrderFor(o.orderNumber, "admin"))!.order.status).toBe("RETURNED");
    expect((await act(owner, r1.id, { action: "refund", amount: 600, method: "Bank" })).status).toBe(200);
    expect((await act(owner, r2.id, { action: "refund", amount: 401, method: "Bank" })).status).toBe(409); // 600 + 401 > 1000
    expect((await act(owner, r2.id, { action: "refund", amount: 400, method: "Bank" })).status).toBe(200);
    const d = (await getOrderFor(o.orderNumber, "admin"))!;
    expect(d.order).toMatchObject({ status: "REFUNDED", paymentStatus: "REFUNDED" });
    expect(d.payments[0].status).toBe("REFUNDED");
    expect(d.history.filter((h) => !h.note?.startsWith("Return RT-")).map((h) => h.toStatus).slice(-2)).toEqual(["RETURNED", "REFUNDED"]);
  });
  it("two simultaneous refunds of the same return pay out once", async () => {
    const a = await requested(2, 1);
    await act(owner, a.id, { action: "approve" }); await act(owner, a.id, { action: "receive", restock: true });
    const rs = await Promise.all([act(owner, a.id, { action: "refund", amount: 500, method: "Bank" }), act(owner, a.id, { action: "refund", amount: 500, method: "Bank" })]);
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
  });
  it("close without refund needs a note and a received return", async () => {
    const a = await requested(2, 1);
    expect((await act(owner, a.id, { action: "close", note: "x" })).status).toBe(409);
    await act(owner, a.id, { action: "approve" }); await act(owner, a.id, { action: "receive", restock: false });
    expect((await act(owner, a.id, { action: "close" })).status).toBe(400);
    expect((await act(owner, a.id, { action: "close", note: "item was used and damaged" })).status).toBe(200);
    expect(await retOf(a.id)).toMatchObject({ status: "CLOSED" });
  });
  it("the customer can cancel until the parcel is received, not after", async () => {
    const a = await requested(2, 1);
    await act(owner, a.id, { action: "approve" });
    await act(owner, a.id, { action: "receive", restock: true });
    const r = await custCancel(req("POST", "/x", { key: a.o.key }), cancelCtx(a.o.orderNumber, a.id));
    expect(r.status).toBe(409);
    const b = await requested(2, 1);
    expect((await custCancel(req("POST", "/x", { key: randomUUID() }), cancelCtx(b.o.orderNumber, b.id))).status).toBe(404);
    expect((await custCancel(req("POST", "/x", { key: b.o.key }), cancelCtx(b.o.orderNumber, b.id))).status).toBe(200);
  });
  it("order line quantities in the database never exceed what was bought", async () => {
    const o = await delivered(2);
    await ask(o, [{ orderItemId: o.item.id, quantity: 2 }]);
    const it = (await db.select().from(orderItems).where(eq(orderItems.id, o.item.id)))[0];
    expect(it.quantity).toBe(2);
    expect((await db.select().from(orders).where(eq(orders.id, o.order.id)))[0].status).toBe("DELIVERED");
  });
});
