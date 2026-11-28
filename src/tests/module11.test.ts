import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { randomUUID } from "crypto";
import { db, pool } from "@/lib/db";
import { productVariants, returnRequests, users } from "@/db/schema";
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
import { POST as payRoute } from "@/app/api/admin/orders/[orderNumber]/payment/route";
import { POST as custReturn } from "@/app/api/orders/[orderNumber]/returns/route";
import { POST as adminAct } from "@/app/api/admin/returns/[id]/route";
import { POST as uploadReceipt } from "@/app/api/admin/receipts/route";
import { GET as getReceipt } from "@/app/api/receipts/[name]/route";
import { GET as csvRoute } from "@/app/api/admin/reports/orders/route";
import { POST as loginRoute } from "@/app/api/auth/login/route";
import { getOrderFor } from "@/lib/checkout/service";
import { csvCell, dailySales, lowStock, normalizeRange, ordersByStatus, pendingActions, pkDate, salesSummary, topProducts } from "@/lib/reports/service";

const HOST = "localhost:3000";
let owner = "", catId = "", ipN = 0, n = 0;
const uniq = () => `${Date.now().toString(36)}${++n}`;
const hdr = (cookie?: string, extra: Record<string, string> = {}) => ({ host: HOST, origin: `http://${HOST}`, "x-forwarded-for": `10.5.0.${++ipN}`, ...(cookie ? { cookie } : {}), ...extra });
const req = (method: string, p: string, body?: unknown, cookie?: string) => new Request(`http://${HOST}${p}`, { method, headers: { "content-type": "application/json", ...hdr(cookie) }, body: body === undefined ? undefined : JSON.stringify(body) });
const onCtx = (orderNumber: string) => ({ params: Promise.resolve({ orderNumber }) });
const idCtx = (id: string) => ({ params: Promise.resolve({ id }) });
const nameCtx = (name: string) => ({ params: Promise.resolve({ name }) });
const cookiesOf = (res: Response) => (res.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).filter((c) => !c.endsWith("="));
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c6300010000050001", "hex");

async function mkUser(role: "STAFF" | "CUSTOMER", perms: string[] = []) {
  const [u] = await db.insert(users).values({ role, name: role, email: `m11${uniq()}@x.com`, passwordHash: await hashPassword("password123"), permissions: perms }).returning();
  return { id: u.id, email: u.email!, cookie: `ls_session=${(await createSession(u.id)).token}` };
}
const upload = (cookie: string | undefined, data: Buffer | string = PNG, name = "r.png") => {
  const fd = new FormData(); fd.append("file", new File([new Uint8Array(typeof data === "string" ? Buffer.from(data) : data)], name));
  return uploadReceipt(new Request(`http://${HOST}/api/admin/receipts`, { method: "POST", headers: hdr(cookie), body: fd }));
};
const move = (on: string, body: Record<string, unknown>) => statusRoute(req("POST", `/api/admin/orders/${on}/status`, body, owner), onCtx(on));
async function order(method: "COD" | "BANK_TRANSFER", opts: { qty?: number; price?: number; userCookie?: string } = {}) {
  const { id } = await (await createP(req("POST", "/api/admin/products", { name: "M11 " + uniq(), categoryId: catId, status: "ACTIVE", variants: [{ sku: "M-" + uniq(), label: "std", price: opts.price ?? 500, stock: 20 }] }, owner))).json();
  const v = (await db.select().from(productVariants).where(eq(productVariants.productId, id)))[0];
  const add = await addItemRoute(req("POST", "/api/cart/items", { variantId: v.id, quantity: opts.qty ?? 2 }, opts.userCookie));
  const cookie = opts.userCookie ?? cookiesOf(add).find((c) => c.startsWith("ls_cart="))!;
  const co = await (await checkout(req("POST", "/api/checkout", { idempotencyKey: randomUUID(), name: "Ali", mobile: "03001234567", province: "Punjab", city: "Lahore", area: "G", line1: "12 Main Blvd", paymentMethod: method }, cookie))).json() as { orderNumber: string; key: string };
  return { ...co, v };
}
async function deliver(on: string) {
  for (const to of ["CONFIRMED", "PROCESSING", "PACKED"]) expect((await move(on, { to })).status).toBe(200);
  expect((await move(on, { to: "SHIPPED", courier: "TCS", trackingNumber: "T" + uniq() })).status).toBe(200);
  expect((await move(on, { to: "DELIVERED" })).status).toBe(200);
}
const hist = async (on: string) => (await getOrderFor(on, "admin"))!.history.map((h) => h.note ?? "");

beforeAll(async () => {
  await db.execute(sql`DELETE FROM rate_limit_buckets`);
  await seed(process.env.DATABASE_URL!);
  const [o] = await db.insert(users).values({ role: "OWNER", name: "O", email: `o${uniq()}@x.com`, passwordHash: await hashPassword("password123") }).returning();
  owner = `ls_session=${(await createSession(o.id)).token}`;
  catId = (await (await createCat(req("POST", "/api/admin/categories", { name: "M11 cat " + uniq() }, owner))).json()).id;
  await putStore(req("PUT", "/api/admin/store", { name: "T", shipping: { flatRate: 0, freeThreshold: null }, bank: { bankName: "HBL", accountTitle: "Shop", accountNumber: "123", iban: "", instructions: "" }, payments: { cod: true, bankTransfer: true } }, owner));
});
beforeEach(async () => { await db.execute(sql`DELETE FROM rate_limit_buckets`); });
afterAll(() => pool.end());

describe("payment and refund receipts", () => {
  it("only staff who may verify payments or record refunds can upload; files are checked by content", async () => {
    expect((await upload(undefined)).status).toBe(401);
    const plain = await mkUser("STAFF", ["orders.view"]);
    expect((await upload(plain.cookie)).status).toBe(403);
    const cust = await mkUser("CUSTOMER");
    expect((await upload(cust.cookie)).status).toBe(403);
    const verifier = await mkUser("STAFF", ["payments.verify"]);
    expect((await upload(verifier.cookie, "<svg onload=alert(1)>", "r.png")).status).toBe(415);
    expect((await upload(verifier.cookie, Buffer.alloc(0))).status).toBe(400);
    const ok = await upload(verifier.cookie);
    expect(ok.status).toBe(201);
    expect((await ok.json()).file).toMatch(/^[a-f0-9]{32}\.png$/);
  });

  it("a bank payment is verified with a receipt; staff and the owning customer can view it, others cannot", async () => {
    const cust = await mkUser("CUSTOMER"), other = await mkUser("CUSTOMER");
    const o = await order("BANK_TRANSFER", { userCookie: cust.cookie });
    const { file } = await (await upload(owner)).json();
    const pay = await payRoute(req("POST", `/api/admin/orders/${o.orderNumber}/payment`, { approve: true, bankReference: "TX1", receipt: file }, owner), onCtx(o.orderNumber));
    expect(pay.status).toBe(200);
    expect((await getOrderFor(o.orderNumber, "admin"))!.payments[0].receiptFile).toBe(file);
    const get = (cookie?: string) => getReceipt(new Request(`http://${HOST}/api/receipts/${file}`, { headers: hdr(cookie) }), nameCtx(file));
    const res = await get(owner);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(Buffer.from(await res.arrayBuffer()).equals(PNG)).toBe(true);
    expect((await get(cust.cookie)).status).toBe(200);
    expect((await get(other.cookie)).status).toBe(404);
    expect((await get(undefined)).status).toBe(404);
    expect((await get((await mkUser("STAFF", ["products.view"])).cookie)).status).toBe(404);
    expect((await get((await mkUser("STAFF", ["orders.view"])).cookie)).status).toBe(200);
  });

  it("refuses unknown, malformed or traversal receipt names, and unattached uploads are never served", async () => {
    const o = await order("BANK_TRANSFER");
    for (const receipt of ["../../etc/passwd", "x.png", "a".repeat(32) + ".png"]) {
      const r = await payRoute(req("POST", `/api/admin/orders/${o.orderNumber}/payment`, { approve: true, bankReference: "T", receipt }, owner), onCtx(o.orderNumber));
      expect(r.status).toBe(400);
    }
    const { file } = await (await upload(owner)).json();
    expect((await getReceipt(new Request(`http://${HOST}/x`, { headers: hdr(owner) }), nameCtx(file))).status).toBe(404); // not attached to anything yet
    expect((await getReceipt(new Request(`http://${HOST}/x`, { headers: hdr(owner) }), nameCtx("../../etc/passwd"))).status).toBe(404);
  });

  it("a refund can carry a receipt, and it is shown on the return", async () => {
    const o = await order("COD"); await deliver(o.orderNumber);
    const d = (await getOrderFor(o.orderNumber, "admin"))!;
    const r = await (await custReturn(req("POST", `/api/orders/${o.orderNumber}/returns`, { items: [{ orderItemId: d.items[0].id, quantity: 1 }], reason: "DEFECTIVE", key: o.key }), onCtx(o.orderNumber))).json();
    const act = (b: Record<string, unknown>) => adminAct(req("POST", `/api/admin/returns/${r.id}`, b, owner), idCtx(r.id));
    await act({ action: "approve" }); await act({ action: "receive", restock: true });
    const { file } = await (await upload(owner)).json();
    expect((await act({ action: "refund", amount: 500, method: "Bank", receipt: "nope.png" })).status).toBe(400);
    expect((await act({ action: "refund", amount: 500, method: "Bank", receipt: file })).status).toBe(200);
    expect((await db.select().from(returnRequests).where(eq(returnRequests.id, r.id)))[0].refundReceiptFile).toBe(file);
    const res = await getReceipt(new Request(`http://${HOST}/x`, { headers: hdr(owner) }), nameCtx(file));
    expect(res.status).toBe(200);
  });
});

describe("return steps in the order's status history", () => {
  it("records requested, approved, received and refunded with the return number", async () => {
    const o = await order("COD", { qty: 2 }); await deliver(o.orderNumber);
    const d = (await getOrderFor(o.orderNumber, "admin"))!;
    const r = await (await custReturn(req("POST", `/api/orders/${o.orderNumber}/returns`, { items: [{ orderItemId: d.items[0].id, quantity: 2 }], reason: "DEFECTIVE", key: o.key }), onCtx(o.orderNumber))).json();
    const act = (b: Record<string, unknown>) => adminAct(req("POST", `/api/admin/returns/${r.id}`, b, owner), idCtx(r.id));
    await act({ action: "approve", note: "ok" }); await act({ action: "receive", restock: true }); await act({ action: "refund", amount: 1000, method: "Bank" });
    const notes = (await hist(o.orderNumber)).filter((x) => x.startsWith("Return RT-"));
    expect(notes).toHaveLength(4);
    expect(notes[0]).toMatch(/requested by the customer \(2 items\)/);
    expect(notes[1]).toMatch(/approved \(ok\)/);
    expect(notes[2]).toMatch(/items received and put back in stock/);
    expect(notes[3]).toMatch(/refund of Rs\. 1000 recorded/);
    const all = await hist(o.orderNumber);
    expect(all.findIndex((x) => x.startsWith("All items returned"))).toBeGreaterThan(all.findIndex((x) => /items received/.test(x)));
  });
  it("records a rejection with its reason", async () => {
    const a = await order("COD"); await deliver(a.orderNumber);
    const da = (await getOrderFor(a.orderNumber, "admin"))!;
    const r = await (await custReturn(req("POST", `/api/orders/${a.orderNumber}/returns`, { items: [{ orderItemId: da.items[0].id, quantity: 1 }], reason: "OTHER", key: a.key }), onCtx(a.orderNumber))).json();
    await adminAct(req("POST", `/api/admin/returns/${r.id}`, { action: "reject", note: "used" }, owner), idCtx(r.id));
    expect((await hist(a.orderNumber)).some((x) => /rejected \(used\)/.test(x))).toBe(true);
  });
  it("a customer can request only one return per order", async () => {
    const o = await order("COD", { qty: 3 }); await deliver(o.orderNumber);
    const d = (await getOrderFor(o.orderNumber, "admin"))!;
    const ask = () => custReturn(req("POST", `/api/orders/${o.orderNumber}/returns`, { items: [{ orderItemId: d.items[0].id, quantity: 1 }], reason: "OTHER", key: o.key }), onCtx(o.orderNumber));
    expect((await ask()).status).toBe(201);
    const second = await ask();
    expect(second.status).toBe(409);
    expect((await second.json()).error).toMatch(/only once/);
  });
});

describe("where people land", () => {
  it("login tells the page where to go: Admin for owner and staff, the shop for customers", async () => {
    const cust = await mkUser("CUSTOMER"), staff = await mkUser("STAFF");
    const login = async (email: string) => (await loginRoute(new Request(`http://${HOST}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json", ...hdr() }, body: JSON.stringify({ identifier: email, password: "password123" }) }))).json();
    expect((await login(cust.email)).next).toBe("/");
    expect((await login(staff.email)).next).toBe("/admin");
  });
});

describe("dashboard and reports", () => {
  it("pending actions, status counts and low stock reflect the data", async () => {
    const before = await pendingActions();
    const o = await order("BANK_TRANSFER");
    const after = await pendingActions();
    expect(after.pending).toBe(before.pending + 1);
    expect(after.bank).toBe(before.bank + 1);
    expect((await ordersByStatus()).find((r) => r.status === "PENDING")!.n).toBeGreaterThan(0);
    await db.update(productVariants).set({ stock: 2 }).where(eq(productVariants.id, o.v.id));
    expect((await lowStock(500)).some((r) => r.stock === 2)).toBe(true);
    await db.update(productVariants).set({ stock: 50, reorderLevel: 0 }).where(eq(productVariants.id, o.v.id));
  });
  it("sales exclude cancelled orders; collected counts only paid ones; refunds are subtracted", async () => {
    const today = pkDate(new Date());
    const base = await salesSummary(today, today);
    const a = await order("COD", { qty: 2, price: 1000 });  // 2000
    const b = await order("COD", { qty: 1, price: 700 });   // 700, cancelled below
    await move(b.orderNumber, { to: "CANCELLED", note: "x" });
    await deliver(a.orderNumber);                            // COD becomes paid on delivery
    const s = await salesSummary(today, today);
    expect(s.orders - base.orders).toBe(1);
    expect(s.value - base.value).toBe(2000);
    expect(s.cancelled - base.cancelled).toBe(1);
    expect(s.collected - base.collected).toBe(2000);
    const d = (await getOrderFor(a.orderNumber, "admin"))!;
    const r = await (await custReturn(req("POST", `/api/orders/${a.orderNumber}/returns`, { items: [{ orderItemId: d.items[0].id, quantity: 1 }], reason: "OTHER", key: a.key }), onCtx(a.orderNumber))).json();
    for (const body of [{ action: "approve" }, { action: "receive", restock: true }, { action: "refund", amount: 1000, method: "Bank" }]) await adminAct(req("POST", `/api/admin/returns/${r.id}`, body, owner), idCtx(r.id));
    const s2 = await salesSummary(today, today);
    expect(s2.refunded - base.refunded).toBe(1000);
    expect(s2.net - base.net).toBe(1000);
    const days = await dailySales(today, today);
    expect(days).toHaveLength(1);
    expect(days[0].value).toBe(s2.value);
    expect((await topProducts(today, today)).length).toBeGreaterThan(0);
  });
  it("date ranges are validated and capped", () => {
    expect(normalizeRange("2026-02-10", "2026-02-01")).toEqual({ from: "2026-02-01", to: "2026-02-10" });
    const r = normalizeRange("1990-01-01", "2026-02-01");
    expect(Date.parse(r.to) - Date.parse(r.from)).toBeLessThanOrEqual(365 * 86_400_000);
    expect(normalizeRange("garbage", "2026-13-45").to).toBe(pkDate(new Date()));
  });
  it("CSV: Owner only, audited, and cells that start like formulas are defused", async () => {
    const staff = await mkUser("STAFF", ["orders.view"]);
    const url = (q = "") => `/api/admin/reports/orders${q}`;
    const get = (c?: string, q = "") => csvRoute(new Request(`http://${HOST}${url(q)}`, { headers: hdr(c) }));
    expect((await get(staff.cookie)).status).toBe(403);
    expect((await get()).status).toBe(401);
    const o = await order("COD");
    await db.execute(sql`UPDATE orders SET customer_name = '=HYPERLINK("http://evil")' WHERE order_number = ${o.orderNumber}`);
    const res = await get(owner);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
    expect(res.headers.get("content-disposition")).toMatch(/orders-\d{4}-\d{2}-\d{2}-to-/);
    const text = await res.text();
    expect(text).toContain(o.orderNumber);
    expect(text).toContain(`"'=HYPERLINK(""http://evil"")"`);
    expect(text).not.toMatch(/,=HYPERLINK/);
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell('a,b')).toBe('"a,b"');
    const [{ c }] = (await db.execute(sql`SELECT count(*)::int AS c FROM audit_logs WHERE action = 'report.export'`)).rows as { c: number }[];
    expect(c).toBeGreaterThan(0);
  });
});
