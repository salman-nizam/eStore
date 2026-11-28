import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { randomUUID } from "crypto";
import { mkdtempSync, existsSync, readdirSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { db, pool } from "@/lib/db";
import { inventoryTransactions, orders, productVariants, users, sessions } from "@/db/schema";
import { createSession, validateSession } from "@/lib/auth/sessions";
import { hashPassword } from "@/lib/auth/password";
import { seed } from "../../scripts/seed";
import { POST as createP } from "@/app/api/admin/products/route";
import { PUT as putP, DELETE as delP } from "@/app/api/admin/products/[id]/route";
import { POST as stockRoute } from "@/app/api/admin/variants/[id]/stock/route";
import { POST as createCat } from "@/app/api/admin/categories/route";
import { PUT as putStore } from "@/app/api/admin/store/route";
import { POST as addItemRoute } from "@/app/api/cart/items/route";
import { POST as checkout } from "@/app/api/checkout/route";
import { GET as listStaffRoute, POST as createStaffRoute } from "@/app/api/admin/staff/route";
import { PATCH as patchStaff } from "@/app/api/admin/staff/[id]/route";
import { POST as staffPw } from "@/app/api/admin/staff/[id]/password/route";
import { POST as statusRoute } from "@/app/api/admin/orders/[orderNumber]/status/route";
import { POST as payRoute } from "@/app/api/admin/orders/[orderNumber]/payment/route";
import { POST as uploadRoute } from "@/app/api/admin/uploads/route";
import { GET as serveImage } from "@/app/uploads/[name]/route";
import { POST as login } from "@/app/api/auth/login/route";
import { getOrderFor } from "@/lib/checkout/service";
import { sniffImage } from "@/lib/uploads";
import { normalizePermissions, can } from "@/lib/permissions";

process.env.UPLOAD_DIR = mkdtempSync(path.join(tmpdir(), "uploads-"));

const HOST = "localhost:3000";
let owner = "", catId = "", ipN = 0, n = 0;
const uniq = () => `${Date.now().toString(36)}${++n}`;
const req = (method: string, p: string, body?: unknown, cookie?: string) =>
  new Request(`http://${HOST}${p}`, { method, headers: { "content-type": "application/json", host: HOST, origin: `http://${HOST}`, "x-forwarded-for": `10.8.0.${++ipN}`, ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
const idCtx = (id: string) => ({ params: Promise.resolve({ id }) });
const onCtx = (orderNumber: string) => ({ params: Promise.resolve({ orderNumber }) });
const cookiesOf = (res: Response) => (res.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).filter((c) => !c.endsWith("="));

async function mkStaff(perms: string[]) {
  const res = await createStaffRoute(req("POST", "/api/admin/staff", { name: "Sara", email: `sara${uniq()}@example.com`, password: "a-long-staff-pass-1", permissions: perms }, owner));
  expect(res.status).toBe(201);
  const s = await res.json();
  return { ...s, cookie: `ls_session=${(await createSession(s.id)).token}` } as { id: string; permissions: string[]; cookie: string; email: string };
}
async function mkProduct(stock = 10) {
  const res = await createP(req("POST", "/api/admin/products", { name: "Pr " + uniq(), categoryId: catId, status: "ACTIVE", variants: [{ sku: "S-" + uniq(), label: "std", price: 500, stock }] }, owner));
  expect(res.status).toBe(201);
  const { id } = await res.json();
  return { id, v: (await db.select().from(productVariants).where(eq(productVariants.productId, id)))[0] };
}
const stockOf = async (id: string) => (await db.select().from(productVariants).where(eq(productVariants.id, id)))[0].stock;
const setStore = (bank = false) => putStore(req("PUT", "/api/admin/store", { name: "T", shipping: { flatRate: 0, freeThreshold: null }, bank: { bankName: "HBL", accountTitle: "Shop", accountNumber: "123", iban: "", instructions: "" }, payments: { cod: true, bankTransfer: bank } }, owner));
async function mkOrder(method: "COD" | "BANK_TRANSFER" = "COD", qty = 2, stock = 10) {
  const p = await mkProduct(stock);
  const add = await addItemRoute(req("POST", "/api/cart/items", { variantId: p.v.id, quantity: qty }));
  const cookie = cookiesOf(add).find((c) => c.startsWith("ls_cart="))!;
  const res = await checkout(req("POST", "/api/checkout", { idempotencyKey: randomUUID(), name: "Ali", mobile: "03001234567", province: "Punjab", city: "Lahore", area: "Gulberg", line1: "12 Main Blvd", paymentMethod: method }, cookie));
  expect(res.status).toBe(201);
  return { ...(await res.json()), p } as { orderNumber: string; key: string; p: { id: string; v: { id: string } } };
}
const move = (c: string, on: string, body: Record<string, unknown>) => statusRoute(req("POST", `/api/admin/orders/${on}/status`, body, c), onCtx(on));
const stat = async (on: string) => (await getOrderFor(on, "admin"))!;

beforeAll(async () => {
  await db.execute(sql`DELETE FROM rate_limit_buckets`);
  await seed(process.env.DATABASE_URL!);
  const [o] = await db.insert(users).values({ role: "OWNER", name: "O", email: `o${uniq()}@x.com`, passwordHash: await hashPassword("password123") }).returning();
  owner = `ls_session=${(await createSession(o.id)).token}`;
  catId = (await (await createCat(req("POST", "/api/admin/categories", { name: "SO cat " + uniq() }, owner))).json()).id;
  await setStore(true);
});
beforeEach(async () => { await db.execute(sql`DELETE FROM rate_limit_buckets`); });
afterAll(() => pool.end());

describe("permissions", () => {
  it("helper rules", () => {
    expect(can({ role: "OWNER" }, "orders.cancel")).toBe(true);
    expect(can({ role: "STAFF", permissions: ["orders.view"] }, "orders.process")).toBe(false);
    expect(can({ role: "CUSTOMER", permissions: ["orders.view"] }, "orders.view")).toBe(false);
    expect(normalizePermissions(["products.edit", "bogus", "orders.process"])).toEqual(["products.view", "products.edit", "orders.view", "orders.process"]);
  });
});

describe("staff management", () => {
  it("only the Owner can list, create or change staff", async () => {
    const s = await mkStaff(["products.view"]);
    expect((await listStaffRoute(req("GET", "/api/admin/staff", undefined, s.cookie))).status).toBe(403);
    expect((await createStaffRoute(req("POST", "/api/admin/staff", {}, s.cookie))).status).toBe(403);
    expect((await patchStaff(req("PATCH", `/api/admin/staff/${s.id}`, { permissions: [...Object.keys({})] }, s.cookie), idCtx(s.id))).status).toBe(403);
    expect((await listStaffRoute(req("GET", "/api/admin/staff", undefined, owner))).status).toBe(200);
  });
  it("validates new accounts and rejects duplicates", async () => {
    expect((await createStaffRoute(req("POST", "/api/admin/staff", { name: "X", email: "bad", password: "short" }, owner))).status).toBe(400);
    const s = await mkStaff([]);
    const dup = await createStaffRoute(req("POST", "/api/admin/staff", { name: "Y", email: s.email, password: "a-long-staff-pass-1" }, owner));
    expect(dup.status).toBe(409);
  });
  it("adds implied permissions and ignores unknown ones", async () => {
    const s = await mkStaff(["products.edit", "nonsense"]);
    expect(s.permissions).toEqual(["products.view", "products.edit"]);
  });
  it("a new staff member can sign in with the starting password", async () => {
    const s = await mkStaff(["products.view"]);
    const res = await login(req("POST", "/api/auth/login", { identifier: s.email, password: "a-long-staff-pass-1" }));
    expect(res.status).toBe(200);
  });
  it("changing permissions takes effect on the next request; disabling signs them out", async () => {
    const s = await mkStaff(["products.view", "products.create"]);
    const body = { name: "Pr " + uniq(), categoryId: catId, status: "DRAFT", variants: [{ sku: "P-" + uniq(), label: "a", price: 10, stock: 1 }] };
    expect((await createP(req("POST", "/api/admin/products", body, s.cookie))).status).toBe(201);
    await patchStaff(req("PATCH", `/api/admin/staff/${s.id}`, { permissions: ["products.view"] }, owner), idCtx(s.id));
    expect((await createP(req("POST", "/api/admin/products", { ...body, name: "Pr " + uniq(), variants: [{ ...body.variants[0], sku: "P-" + uniq() }] }, s.cookie))).status).toBe(403);
    expect((await patchStaff(req("PATCH", `/api/admin/staff/${s.id}`, { status: "DISABLED" }, owner), idCtx(s.id))).status).toBe(200);
    expect(await validateSession(s.cookie.split("=")[1])).toBeNull();
    expect(await db.select().from(sessions).where(eq(sessions.userId, s.id))).toHaveLength(0);
    expect((await login(req("POST", "/api/auth/login", { identifier: s.email, password: "a-long-staff-pass-1" }))).status).toBe(401);
  });
  it("Owner password reset signs the staff member out and the new password works", async () => {
    const s = await mkStaff(["products.view"]);
    expect((await staffPw(req("POST", `/api/admin/staff/${s.id}/password`, { password: "short" }, owner), idCtx(s.id))).status).toBe(400);
    expect((await staffPw(req("POST", `/api/admin/staff/${s.id}/password`, { password: "another-long-pass-2" }, owner), idCtx(s.id))).status).toBe(200);
    expect(await validateSession(s.cookie.split("=")[1])).toBeNull();
    expect((await login(req("POST", "/api/auth/login", { identifier: s.email, password: "another-long-pass-2" }))).status).toBe(200);
  });
  it("cannot manage the Owner or customers through the staff API", async () => {
    const [c] = await db.insert(users).values({ name: "C", email: `c${uniq()}@x.com`, passwordHash: "x" }).returning();
    expect((await patchStaff(req("PATCH", `/api/admin/staff/${c.id}`, { status: "DISABLED" }, owner), idCtx(c.id))).status).toBe(404);
  });
});

describe("staff product permissions", () => {
  it("each product action needs its own permission", async () => {
    const p = await mkProduct();
    const none = await mkStaff(["orders.view"]);
    const edit = await mkStaff(["products.edit"]);
    const stock = await mkStaff(["stock.adjust"]);
    const arch = await mkStaff(["products.archive"]);
    const put = (c: string) => putP(req("PUT", `/api/admin/products/${p.id}`, { name: "Renamed " + uniq(), categoryId: catId, status: "ACTIVE", variants: [{ id: p.v.id, sku: p.v.sku, label: "std", price: 500 }] }, c), idCtx(p.id));
    expect((await put(none.cookie)).status).toBe(403);
    expect((await put(stock.cookie)).status).toBe(403);
    expect((await put(edit.cookie)).status).toBe(200);
    const adj = (c: string) => stockRoute(req("POST", `/api/admin/variants/${p.v.id}/stock`, { delta: 1, reason: "MANUAL_ADJUSTMENT" }, c), idCtx(p.v.id));
    expect((await adj(edit.cookie)).status).toBe(403);
    expect((await adj(stock.cookie)).status).toBe(200);
    expect((await delP(req("DELETE", `/api/admin/products/${p.id}`, undefined, edit.cookie), idCtx(p.id))).status).toBe(403);
    expect((await delP(req("DELETE", `/api/admin/products/${p.id}`, undefined, arch.cookie), idCtx(p.id))).status).toBe(200);
  });
});

describe("image upload", () => {
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
  const up = (data: Buffer, cookie: string, name = "pic.png", type = "image/png") => {
    const fd = new FormData(); fd.append("file", new File([new Uint8Array(data)], name, { type }));
    return uploadRoute(new Request(`http://${HOST}/api/admin/uploads`, { method: "POST", headers: { host: HOST, origin: `http://${HOST}`, "x-forwarded-for": `10.8.1.${++ipN}`, cookie }, body: fd }));
  };
  it("sniffs types by content", () => {
    expect(sniffImage(png)).toBe("png");
    expect(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0]))).toBe("jpg");
    expect(sniffImage(Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBPVP8 ")]))).toBe("webp");
    expect(sniffImage(Buffer.from("<svg onload=alert(1)>"))).toBeNull();
  });
  it("stores a valid image under a random name and serves it with safe headers", async () => {
    const res = await up(png, owner);
    expect(res.status).toBe(201);
    const { url } = await res.json();
    expect(url).toMatch(/^\/uploads\/[a-f0-9]{32}\.png$/);
    const name = url.split("/").pop()!;
    expect(existsSync(path.join(process.env.UPLOAD_DIR!, name))).toBe(true);
    const got = await serveImage(new Request(`http://${HOST}${url}`), { params: Promise.resolve({ name }) });
    expect(got.status).toBe(200);
    expect(got.headers.get("content-type")).toBe("image/png");
    expect(got.headers.get("x-content-type-options")).toBe("nosniff");
    expect(Buffer.from(await got.arrayBuffer()).equals(png)).toBe(true);
  });
  it("refuses SVG/HTML even when renamed .png, and files over 5 MB", async () => {
    const before = readdirSync(process.env.UPLOAD_DIR!).length;
    expect((await up(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'/>"), owner, "x.png")).status).toBe(415);
    expect((await up(Buffer.from("<html><script>alert(1)</script>"), owner, "x.png", "image/png")).status).toBe(415);
    expect((await up(Buffer.concat([png, Buffer.alloc(5 * 1024 * 1024)]), owner)).status).toBe(413);
    expect(readdirSync(process.env.UPLOAD_DIR!).length).toBe(before);
  });
  it("blocks path tricks when serving", async () => {
    for (const name of ["../../etc/passwd", "..%2f..%2fpasswd", "a.png", "x".repeat(32) + ".svg"]) {
      expect((await serveImage(new Request(`http://${HOST}/uploads/x`), { params: Promise.resolve({ name }) })).status).toBe(404);
    }
  });
  it("needs product permission and a signed-in admin", async () => {
    expect((await up(png, "")).status).toBe(401);
    const viewer = await mkStaff(["orders.view"]);
    expect((await up(png, viewer.cookie)).status).toBe(403);
    const adder = await mkStaff(["products.create"]);
    expect((await up(png, adder.cookie)).status).toBe(201);
  });
});

describe("order processing", () => {
  it("walks a COD order to delivered: shipment saved, cash marked collected", async () => {
    const o = await mkOrder("COD");
    const staff = await mkStaff(["orders.process"]);
    for (const to of ["CONFIRMED", "PROCESSING", "PACKED"]) expect((await move(staff.cookie, o.orderNumber, { to })).status).toBe(200);
    const noShip = await move(staff.cookie, o.orderNumber, { to: "SHIPPED" });
    expect(noShip.status).toBe(400);
    expect((await move(staff.cookie, o.orderNumber, { to: "SHIPPED", courier: "TCS", trackingNumber: "TCS123" })).status).toBe(200);
    expect((await move(staff.cookie, o.orderNumber, { to: "DELIVERED" })).status).toBe(200);
    const d = await stat(o.orderNumber);
    expect(d.order).toMatchObject({ status: "DELIVERED", paymentStatus: "PAID" });
    expect(d.shipments[0]).toMatchObject({ courier: "TCS", trackingNumber: "TCS123" });
    expect(d.shipments[0].deliveredAt).not.toBeNull();
    expect(d.payments[0]).toMatchObject({ status: "PAID" });
    expect(d.history.map((h) => h.toStatus)).toEqual(["PENDING", "CONFIRMED", "PROCESSING", "PACKED", "SHIPPED", "DELIVERED"]);
  });
  it("rejects skipping steps and moving finished orders", async () => {
    const o = await mkOrder("COD");
    expect((await move(owner, o.orderNumber, { to: "SHIPPED", courier: "a", trackingNumber: "b" })).status).toBe(409);
    expect((await move(owner, o.orderNumber, { to: "DELIVERED" })).status).toBe(409);
    expect((await move(owner, o.orderNumber, { to: "CANCELLED" })).status).toBe(200);
    expect((await move(owner, o.orderNumber, { to: "CONFIRMED" })).status).toBe(409);
  });
  it("process and cancel are separate permissions; orders.view alone changes nothing", async () => {
    const o = await mkOrder("COD");
    const viewer = await mkStaff(["orders.view"]);
    const proc = await mkStaff(["orders.process"]);
    const canc = await mkStaff(["orders.cancel"]);
    expect((await move(viewer.cookie, o.orderNumber, { to: "CONFIRMED" })).status).toBe(403);
    expect((await move(proc.cookie, o.orderNumber, { to: "CANCELLED" })).status).toBe(403);
    expect((await move(canc.cookie, o.orderNumber, { to: "CONFIRMED" })).status).toBe(403);
    expect((await move(proc.cookie, o.orderNumber, { to: "CONFIRMED" })).status).toBe(200);
    expect((await move(canc.cookie, o.orderNumber, { to: "CANCELLED" })).status).toBe(200);
    const nobody = await mkStaff(["products.view"]);
    expect((await move(nobody.cookie, o.orderNumber, { to: "CONFIRMED" })).status).toBe(403);
  });
  it("cancelling returns stock once, with a ledger entry; the audit trail names the actor", async () => {
    const o = await mkOrder("COD", 3);
    expect(await stockOf(o.p.v.id)).toBe(7);
    expect((await move(owner, o.orderNumber, { to: "CANCELLED", note: "customer called" })).status).toBe(200);
    expect(await stockOf(o.p.v.id)).toBe(10);
    expect((await move(owner, o.orderNumber, { to: "CANCELLED" })).status).toBe(409);
    expect(await stockOf(o.p.v.id)).toBe(10);
    const d = await stat(o.orderNumber);
    expect(d.order.paymentStatus).toBe("FAILED");
    expect(d.history.at(-1)).toMatchObject({ toStatus: "CANCELLED", note: "customer called" });
    expect(d.history.at(-1)!.actorUserId).not.toBeNull();
    const led = await db.select().from(inventoryTransactions).where(eq(inventoryTransactions.orderId, d.order.id));
    expect(led.map((l) => l.reason)).toEqual(expect.arrayContaining(["ORDER_PLACED", "ORDER_CANCELLED"]));
  });
  it("two simultaneous cancels return stock only once", async () => {
    const o = await mkOrder("COD", 4);
    const rs = await Promise.all([move(owner, o.orderNumber, { to: "CANCELLED" }), move(owner, o.orderNumber, { to: "CANCELLED" })]);
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await stockOf(o.p.v.id)).toBe(10);
  });
  it("bank transfer: locked until payment is verified; reference required; only payments.verify may verify", async () => {
    const o = await mkOrder("BANK_TRANSFER");
    const proc = await mkStaff(["orders.process"]);
    const ver = await mkStaff(["payments.verify"]);
    expect((await move(proc.cookie, o.orderNumber, { to: "CONFIRMED" })).status).toBe(200);
    expect((await move(proc.cookie, o.orderNumber, { to: "PROCESSING" })).status).toBe(409);
    const pay = (c: string, b: unknown) => payRoute(req("POST", `/api/admin/orders/${o.orderNumber}/payment`, b, c), onCtx(o.orderNumber));
    expect((await pay(proc.cookie, { approve: true, bankReference: "X" })).status).toBe(403);
    expect((await pay(ver.cookie, { approve: true })).status).toBe(400);
    expect((await pay(ver.cookie, { approve: true, bankReference: "TXN-998" })).status).toBe(200);
    expect((await pay(ver.cookie, { approve: true, bankReference: "TXN-998" })).status).toBe(409);
    const d = await stat(o.orderNumber);
    expect(d.order.paymentStatus).toBe("PAID");
    expect(d.payments[0]).toMatchObject({ status: "PAID", bankReference: "TXN-998" });
    expect(d.payments[0].verifiedById).not.toBeNull();
    expect((await move(proc.cookie, o.orderNumber, { to: "PROCESSING" })).status).toBe(200);
  });
  it("rejecting a bank payment marks it failed; the order can then be cancelled", async () => {
    const o = await mkOrder("BANK_TRANSFER");
    expect((await payRoute(req("POST", `/api/admin/orders/${o.orderNumber}/payment`, { approve: false, note: "no money" }, owner), onCtx(o.orderNumber))).status).toBe(200);
    expect((await stat(o.orderNumber)).order.paymentStatus).toBe("FAILED");
    expect((await move(owner, o.orderNumber, { to: "CANCELLED" })).status).toBe(200);
  });
  it("COD orders cannot be 'verified' as bank payments", async () => {
    const o = await mkOrder("COD");
    expect((await payRoute(req("POST", `/api/admin/orders/${o.orderNumber}/payment`, { approve: true, bankReference: "x" }, owner), onCtx(o.orderNumber))).status).toBe(400);
  });
  it("courier brings a parcel back undelivered: optional restock; an unpaid COD order cannot be refunded", async () => {
    const o = await mkOrder("COD", 2);
    for (const to of ["CONFIRMED", "PROCESSING", "PACKED"]) await move(owner, o.orderNumber, { to });
    await move(owner, o.orderNumber, { to: "SHIPPED", courier: "TCS", trackingNumber: "T1" });
    expect(await stockOf(o.p.v.id)).toBe(8);
    expect((await move(owner, o.orderNumber, { to: "RETURNED", restock: true })).status).toBe(200);
    expect(await stockOf(o.p.v.id)).toBe(10);
    expect((await stat(o.orderNumber)).history.at(-1)!.note).toMatch(/Stock returned/);
    expect((await move(owner, o.orderNumber, { to: "REFUNDED" })).status).toBe(409); // never paid
  });
  it("after delivery the order page transition to RETURNED is closed: use return requests", async () => {
    const o = await mkOrder("COD", 1);
    for (const to of ["CONFIRMED", "PROCESSING", "PACKED"]) await move(owner, o.orderNumber, { to });
    await move(owner, o.orderNumber, { to: "SHIPPED", courier: "TCS", trackingNumber: "T3" });
    await move(owner, o.orderNumber, { to: "DELIVERED" });
    expect((await move(owner, o.orderNumber, { to: "RETURNED" })).status).toBe(409);
  });
  it("a return without restock leaves stock alone", async () => {
    const o = await mkOrder("COD", 2);
    for (const to of ["CONFIRMED", "PROCESSING", "PACKED"]) await move(owner, o.orderNumber, { to });
    await move(owner, o.orderNumber, { to: "SHIPPED", courier: "TCS", trackingNumber: "T2" });
    expect((await move(owner, o.orderNumber, { to: "RETURNED", restock: false })).status).toBe(200);
    expect(await stockOf(o.p.v.id)).toBe(8);
  });
  it("the customer can no longer cancel once staff confirmed the order", async () => {
    const o = await mkOrder("COD");
    await move(owner, o.orderNumber, { to: "CONFIRMED" });
    const { POST: cancel } = await import("@/app/api/orders/[orderNumber]/cancel/route");
    const r = await cancel(req("POST", `/api/orders/${o.orderNumber}/cancel`, { key: o.key }), onCtx(o.orderNumber));
    expect(r.status).toBe(409);
    expect((await db.select().from(orders).where(eq(orders.orderNumber, o.orderNumber)))[0].status).toBe("CONFIRMED");
  });
});
