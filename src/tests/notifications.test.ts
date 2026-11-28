import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createServer, type Server } from "http";
import { createHmac, randomUUID } from "crypto";
import { mkdtempSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import type { AddressInfo } from "net";
import { eq, sql } from "drizzle-orm";
import { SMTPServer } from "smtp-server";

process.env.SECRETS_KEY_FILE = path.join(mkdtempSync(path.join(tmpdir(), "sk-")), "secrets.key");
process.env.APP_URL = "https://shop.example.test";

import { db, pool } from "@/lib/db";
import { notifications, orders, productVariants, storeSettings, users } from "@/db/schema";
import { createSession } from "@/lib/auth/sessions";
import { hashPassword } from "@/lib/auth/password";
import { seed } from "../../scripts/seed";
import { POST as createP } from "@/app/api/admin/products/route";
import { POST as createCat } from "@/app/api/admin/categories/route";
import { POST as addItemRoute } from "@/app/api/cart/items/route";
import { POST as checkout } from "@/app/api/checkout/route";
import { POST as createStaffRoute } from "@/app/api/admin/staff/route";
import { POST as statusRoute } from "@/app/api/admin/orders/[orderNumber]/status/route";
import { GET as getCfg, PUT as putCfg } from "@/app/api/admin/notifications/route";
import { POST as testRoute } from "@/app/api/admin/notifications/test/route";
import { POST as retryRoute } from "@/app/api/admin/notifications/retry/route";
import { POST as jobRoute } from "@/app/api/jobs/notifications/route";
import { GET as hookGet, POST as hookPost } from "@/app/api/webhooks/whatsapp/route";
import { processOutbox } from "@/lib/notifications/outbox";
import { getSecrets, defaultConfig } from "@/lib/notifications/config";
import { open as unseal } from "@/lib/notifications/secrets";
import { EVENT_KEYS, toWhatsAppNumber } from "@/lib/notifications/events";
import { renderEmail } from "@/lib/notifications/messages";

const HOST = "localhost:3000";
let owner = "", catId = "", ipN = 0, n = 0;
const uniq = () => `${Date.now().toString(36)}${++n}`;
const req = (method: string, p: string, body?: unknown, cookie?: string, headers: Record<string, string> = {}) =>
  new Request(`http://${HOST}${p}`, { method, headers: { "content-type": "application/json", host: HOST, origin: `http://${HOST}`, "x-forwarded-for": `10.5.0.${++ipN}`, ...(cookie ? { cookie } : {}), ...headers }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
const onCtx = (orderNumber: string) => ({ params: Promise.resolve({ orderNumber }) });
const cookiesOf = (res: Response) => (res.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).filter((c) => !c.endsWith("="));

// ── local servers standing in for the mail provider and for Meta ──
const inbox: string[] = [];
let smtp: SMTPServer, meta: Server, metaPort = 0;
const metaCalls: { url: string; auth: string; body: any }[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
let metaMode: "ok" | "error" = "ok";

const baseInput = (over: Record<string, unknown> = {}) => ({
  email: { enabled: true, host: "127.0.0.1", port: (smtp.server.address() as AddressInfo).port, secure: false, user: "", fromName: "Test Shop", fromEmail: "orders@shop.test" },
  whatsapp: { enabled: true, confirmButtons: true, phoneNumberId: "1234567890", apiVersion: "v21.0", templates: { "order.placed": { name: "order_received", language: "en" }, "order.shipped": { name: "order_shipped", language: "en" }, "owner.new_order": { name: "owner_new_order", language: "en" } } },
  owner: { alertEmail: "owner@shop.test", alertWhatsapp: "0311 2223334" },
  events: Object.fromEntries(EVENT_KEYS.map((k) => [k, { email: true, whatsapp: true }])) as Record<string, unknown>,
  secrets: { waToken: "TOKEN-123", waAppSecret: "appsecret-xyz", waVerifyToken: "verify-me", smtpPass: "smtp-pass-1" },
  ...over,
});
const save = (body: unknown, cookie = owner) => putCfg(req("PUT", "/api/admin/notifications", body, cookie));

async function mkStaff(perms: string[]) {
  const s = await (await createStaffRoute(req("POST", "/api/admin/staff", { name: "S", email: `s${uniq()}@example.com`, password: "a-long-staff-pass-1", permissions: perms }, owner))).json();
  return `ls_session=${(await createSession(s.id)).token}`;
}
async function mkOrder(over: Record<string, unknown> = {}, qty = 2) {
  const res0 = await createP(req("POST", "/api/admin/products", { name: "Nt " + uniq(), categoryId: catId, status: "ACTIVE", variants: [{ sku: "N-" + uniq(), label: "std", price: 500, stock: 10 }] }, owner));
  const v = (await db.select().from(productVariants).where(eq(productVariants.productId, (await res0.json()).id)))[0];
  const cookie = cookiesOf(await addItemRoute(req("POST", "/api/cart/items", { variantId: v.id, quantity: qty }))).find((c) => c.startsWith("ls_cart="))!;
  const co = await (await checkout(req("POST", "/api/checkout", { idempotencyKey: randomUUID(), name: "Ali Khan", mobile: "03001234567", email: "ali@example.com", province: "Punjab", city: "Lahore", area: "G", line1: "12 Main Blvd", paymentMethod: "COD", whatsappOptIn: true, ...over }, cookie))).json() as { orderNumber: string; key: string };
  return { ...co, v };
}
const rowsFor = async (orderNumber: string) => { const [o] = await db.select().from(orders).where(eq(orders.orderNumber, orderNumber)); return { o, rows: await db.select().from(notifications).where(eq(notifications.orderId, o.id)) }; };
const move = (on: string, body: Record<string, unknown>) => statusRoute(req("POST", `/api/admin/orders/${on}/status`, body, owner), onCtx(on));
const clearOutbox = () => db.execute(sql`DELETE FROM notifications`);
const signed = (raw: string, secret = "appsecret-xyz") => "sha256=" + createHmac("sha256", secret).update(raw).digest("hex");
const hook = (payload: unknown, sig?: string) => { const raw = JSON.stringify(payload); return hookPost(new Request(`http://${HOST}/api/webhooks/whatsapp`, { method: "POST", headers: { "x-hub-signature-256": sig ?? signed(raw), "content-type": "application/json" }, body: raw })); };
const reply = (from: string, payload: string, id = "wamid." + uniq()) => ({ entry: [{ changes: [{ value: { messages: [{ id, from, type: "button", button: { payload } }] } }] }] });

beforeAll(async () => {
  smtp = new SMTPServer({ authOptional: true, disabledCommands: ["STARTTLS", "AUTH"], onData(stream, _s, cb) { const ch: Buffer[] = []; stream.on("data", (c) => ch.push(c)); stream.on("end", () => { inbox.push(Buffer.concat(ch).toString("utf8")); cb(); }); } });
  await new Promise<void>((r) => smtp.listen(0, "127.0.0.1", r));
  meta = createServer((rq, rs) => {
    const chunks: Buffer[] = [];
    rq.on("data", (c) => chunks.push(c));
    rq.on("end", () => {
      metaCalls.push({ url: rq.url ?? "", auth: String(rq.headers.authorization), body: JSON.parse(Buffer.concat(chunks).toString() || "{}") });
      rs.setHeader("content-type", "application/json");
      if (metaMode === "error") { rs.statusCode = 400; rs.end(JSON.stringify({ error: { message: "Template does not exist", code: 132001 } })); } else rs.end(JSON.stringify({ messages: [{ id: "wamid.OK" + metaCalls.length }] }));
    });
  });
  await new Promise<void>((r) => meta.listen(0, "127.0.0.1", r));
  metaPort = (meta.address() as AddressInfo).port;
  process.env.WHATSAPP_API_BASE = `http://127.0.0.1:${metaPort}`;
  await db.execute(sql`DELETE FROM rate_limit_buckets`);
  await seed(process.env.DATABASE_URL!);
  const [o] = await db.insert(users).values({ role: "OWNER", name: "O", email: `o${uniq()}@x.com`, passwordHash: await hashPassword("password123") }).returning();
  owner = `ls_session=${(await createSession(o.id)).token}`;
  catId = (await (await createCat(req("POST", "/api/admin/categories", { name: "Nt cat " + uniq() }, owner))).json()).id;
});
beforeEach(async () => { inbox.length = 0; metaCalls.length = 0; metaMode = "ok"; await db.execute(sql`DELETE FROM rate_limit_buckets`); await clearOutbox(); expect((await save(baseInput())).status).toBe(200); });
afterAll(async () => {
  await db.execute(sql`DELETE FROM store_settings WHERE key LIKE 'notify.%'`); // do not leak into other test files
  await new Promise((r) => smtp.close(() => r(null))); await new Promise((r) => meta.close(() => r(null))); await pool.end();
});

describe("settings screen API", () => {
  it("is Owner-only", async () => {
    const staff = await mkStaff(["orders.view", "orders.process"]);
    expect((await getCfg(req("GET", "/api/admin/notifications", undefined, staff))).status).toBe(403);
    expect((await save(baseInput(), staff)).status).toBe(403);
    expect((await testRoute(req("POST", "/api/admin/notifications/test", { channel: "email", to: "a@b.co" }, staff))).status).toBe(403);
    expect((await retryRoute(req("POST", "/api/admin/notifications/retry", {}, staff))).status).toBe(403);
  });
  it("stores credentials encrypted and never sends them back", async () => {
    const res = await getCfg(req("GET", "/api/admin/notifications", undefined, owner));
    const text = await res.text();
    expect(text).not.toMatch(/TOKEN-123|appsecret-xyz|smtp-pass-1|verify-me/);
    expect(JSON.parse(text).secrets).toEqual({ smtpPass: true, waToken: true, waAppSecret: true, waVerifyToken: true });
    const [row] = await db.select().from(storeSettings).where(eq(storeSettings.key, "notify.secrets"));
    const raw = JSON.stringify(row.value);
    expect(raw).not.toMatch(/TOKEN-123|appsecret-xyz|smtp-pass-1/);
    expect(unseal(row.value as never).waToken).toBe("TOKEN-123");
    const all = await db.execute(sql`select value::text as v from store_settings where key like 'notify.%' or key = 'audit'`);
    expect(JSON.stringify(all.rows)).not.toMatch(/TOKEN-123/);
    const audit = await db.execute(sql`select after::text as a from audit_logs where action = 'notifications.settings' order by created_at desc limit 1`);
    expect(String(audit.rows[0].a)).not.toMatch(/TOKEN-123|smtp-pass-1/);
  });
  it("blank secret fields keep what is saved; a new value replaces it", async () => {
    await save(baseInput({ secrets: {} }));
    expect((await getSecrets()).waToken).toBe("TOKEN-123");
    await save(baseInput({ secrets: { waToken: "NEW-TOKEN" } }));
    expect(await getSecrets()).toMatchObject({ waToken: "NEW-TOKEN", smtpPass: "smtp-pass-1" });
    await save(baseInput({ secrets: { waToken: "TOKEN-123" } }));
  });
  it("validates", async () => {
    expect((await save(baseInput({ email: { ...baseInput().email, host: "" } }))).status).toBe(400);
    expect((await save(baseInput({ email: { ...baseInput().email, fromEmail: "nope" } }))).status).toBe(400);
    expect((await save(baseInput({ whatsapp: { ...baseInput().whatsapp, phoneNumberId: "" } }))).status).toBe(400);
    expect((await save(baseInput({ whatsapp: { ...baseInput().whatsapp, apiVersion: "latest" } }))).status).toBe(400);
    expect((await save(baseInput({ whatsapp: { ...baseInput().whatsapp, templates: { "order.placed": { name: "Bad Name!", language: "en" } } } }))).status).toBe(400);
    expect((await save(baseInput({ owner: { alertEmail: "x", alertWhatsapp: "" } }))).status).toBe(400);
    expect((await save(baseInput({ owner: { alertEmail: "", alertWhatsapp: "123" } }))).status).toBe(400);
  });
});

describe("test buttons", () => {
  it("sends a real test email through the saved SMTP settings", async () => {
    const res = await testRoute(req("POST", "/api/admin/notifications/test", { channel: "email", to: "me@example.com" }, owner));
    expect(res.status).toBe(200);
    expect((await res.json()).ok).toBe(true);
    expect(inbox.at(-1)).toMatch(/Subject: Test email from/);
    expect(inbox.at(-1)).toMatch(/orders@shop\.test/);
  });
  it("reports a wrong mail server plainly", async () => {
    await save(baseInput({ email: { ...baseInput().email, port: 1 } }));
    const res = await testRoute(req("POST", "/api/admin/notifications/test", { channel: "email", to: "me@example.com" }, owner));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/test failed/i);
  });
  it("sends a WhatsApp template message in the Cloud API format, with the saved token", async () => {
    const res = await testRoute(req("POST", "/api/admin/notifications/test", { channel: "whatsapp", to: "0300 1234567", event: "order.shipped" }, owner));
    expect(res.status).toBe(200);
    const c = metaCalls.at(-1)!;
    expect(c.url).toBe("/v21.0/1234567890/messages");
    expect(c.auth).toBe("Bearer TOKEN-123");
    expect(c.body).toMatchObject({ messaging_product: "whatsapp", to: "923001234567", type: "template", template: { name: "order_shipped", language: { code: "en" } } });
    expect(c.body.template.components[0].parameters.map((p: { text: string }) => p.text)).toEqual(["Test", "TEST-0001", "TCS", "TEST123"]);
  });
  it("tells the Owner when WhatsApp refuses, or when a template name is missing", async () => {
    metaMode = "error";
    const r1 = await testRoute(req("POST", "/api/admin/notifications/test", { channel: "whatsapp", to: "03001234567", event: "order.shipped" }, owner));
    expect(r1.status).toBe(400);
    expect((await r1.json()).error).toMatch(/Template does not exist/);
    const r2 = await testRoute(req("POST", "/api/admin/notifications/test", { channel: "whatsapp", to: "03001234567", event: "order.delivered" }, owner));
    expect((await r2.json()).error).toMatch(/No WhatsApp template name/);
  });
  it("is rate limited", async () => {
    for (let i = 0; i < 10; i++) await testRoute(req("POST", "/api/admin/notifications/test", { channel: "email", to: "me@example.com" }, owner));
    expect((await testRoute(req("POST", "/api/admin/notifications/test", { channel: "email", to: "me@example.com" }, owner))).status).toBe(429);
  });
});

describe("events become messages", () => {
  it("a new order queues the customer's email and WhatsApp plus the owner's alerts; the outbox sends them", async () => {
    const o = await mkOrder();
    const { rows } = await rowsFor(o.orderNumber);
    expect(rows.map((r) => `${r.channel}:${r.template}:${r.recipient}`).sort()).toEqual([
      "EMAIL:order.placed:ali@example.com", "EMAIL:owner.new_order:owner@shop.test",
      "WHATSAPP:order.placed:923001234567", "WHATSAPP:owner.new_order:923112223334",
    ].sort());
    expect(await processOutbox()).toMatchObject({ sent: 4, failed: 0, skipped: 0 });
    const mine = inbox.find((m) => m.includes("ali@example.com"))!;
    expect(mine).toMatch(new RegExp(`We received your order ${o.orderNumber}`));
    expect(mine.replace(/=\r?\n/g, "").replace(/=3D/g, "=")).toContain(`https://shop.example.test/order/${o.orderNumber}?k=${o.key}`);
    expect(inbox.find((m) => m.includes("owner@shop.test"))!.replace(/=\r?\n/g, "").replace(/=3D/g, "=")).toContain(`/admin/orders/${o.orderNumber}`); // owner gets the admin link, not the customer's secret
    const placed = metaCalls.find((c) => c.body.template.name === "order_received")!;
    expect(placed.body.template.components[0].parameters.map((p: { text: string }) => p.text)).toEqual(["Ali Khan", o.orderNumber, "Rs. 1,250".replace("1,250", "1,000")]);
    expect(placed.body.template.components.slice(1).map((c: { parameters: { payload: string }[] }) => c.parameters[0].payload)).toEqual([`CONFIRM:${o.orderNumber}`, `CANCEL:${o.orderNumber}`]);
    const after = await rowsFor(o.orderNumber);
    expect(after.rows.every((r) => r.status === "SENT")).toBe(true);
    expect(after.rows.find((r) => r.channel === "WHATSAPP")!.providerMessageId).toMatch(/wamid/);
    expect(after.o.whatsappState).toBe("REQUEST_SENT");
  });
  it("does not queue what the customer did not ask for or the Owner switched off", async () => {
    const a = await mkOrder({ email: "", whatsappOptIn: false });
    expect((await rowsFor(a.orderNumber)).rows.map((r) => r.template)).toEqual(expect.not.arrayContaining(["order.placed"]));
    await save(baseInput({ events: { ...baseInput().events as object, "order.placed": { email: false, whatsapp: false }, "order.confirmed": { email: true, whatsapp: false } } }));
    const b = await mkOrder();
    expect((await rowsFor(b.orderNumber)).rows.filter((r) => r.template === "order.placed")).toHaveLength(0);
    await move(b.orderNumber, { to: "CONFIRMED" });
    expect((await rowsFor(b.orderNumber)).rows.filter((r) => r.template === "order.confirmed").map((r) => r.channel)).toEqual(["EMAIL"]);
  });
  it("sends nothing when email and WhatsApp are switched off", async () => {
    await save(baseInput({ email: { ...baseInput().email, enabled: false }, whatsapp: { ...baseInput().whatsapp, enabled: false } }));
    const o = await mkOrder();
    expect((await rowsFor(o.orderNumber)).rows).toHaveLength(0);
  });
  it("status changes message the customer with tracking details", async () => {
    const o = await mkOrder();
    await clearOutbox();
    for (const to of ["CONFIRMED", "PROCESSING", "PACKED"]) await move(o.orderNumber, { to });
    await move(o.orderNumber, { to: "SHIPPED", courier: "Leopards", trackingNumber: "LP-77" });
    await processOutbox();
    const shipped = inbox.find((m) => m.includes("has been shipped"))!;
    expect(shipped).toMatch(/Leopards/); expect(shipped).toMatch(/LP-77/);
    expect(metaCalls.find((c) => c.body.template.name === "order_shipped")!.body.template.components[0].parameters.map((p: { text: string }) => p.text)).toEqual(["Ali Khan", o.orderNumber, "Leopards", "LP-77"]);
  });
  it("a message problem never blocks the order change", async () => {
    await save(baseInput({ email: { ...baseInput().email, port: 1 } }));
    const o = await mkOrder();
    expect((await move(o.orderNumber, { to: "CONFIRMED" })).status).toBe(200);
  });
  it("owner messages are escaped in HTML and phone numbers convert correctly", () => {
    expect(renderEmail("order.placed", { storeName: "A<b>", name: "<script>x</script>", orderNumber: "1", total: "Rs. 1" }).html).not.toMatch(/<script>/);
    expect(toWhatsAppNumber("03001234567")).toBe("923001234567");
  });
});

describe("failures and retries", () => {
  it("retries a failing WhatsApp message with delays, then gives up and marks the order's WhatsApp state", async () => {
    metaMode = "error";
    const o = await mkOrder();
    await db.update(notifications).set({ status: "SKIPPED" }).where(sql`channel = 'EMAIL'`);
    for (let i = 1; i <= 5; i++) {
      await db.execute(sql`UPDATE notifications SET run_after = now() - interval '1 minute' WHERE status = 'PENDING'`);
      await processOutbox();
      const wa = (await rowsFor(o.orderNumber)).rows.filter((r) => r.channel === "WHATSAPP");
      expect(wa.every((r) => r.attempts === i)).toBe(true);
      if (i < 5) { expect(wa.every((r) => r.status === "PENDING" && r.runAfter.getTime() > Date.now())).toBe(true); }
    }
    const final = await rowsFor(o.orderNumber);
    const wa = final.rows.filter((r) => r.channel === "WHATSAPP");
    expect(wa.every((r) => r.status === "FAILED" && /Template does not exist/.test(r.lastError ?? ""))).toBe(true);
    expect(final.o.whatsappState).toBe("SEND_FAILED");
  });
  it("messages not yet due are left alone; the Owner can requeue failed ones", async () => {
    metaMode = "error";
    const o = await mkOrder();
    await processOutbox();
    expect(await processOutbox()).toMatchObject({ sent: 0, failed: 0 }); // run_after pushed into the future
    await db.update(notifications).set({ status: "FAILED" }).where(eq(notifications.orderId, (await rowsFor(o.orderNumber)).o.id));
    metaMode = "ok";
    const r = await retryRoute(req("POST", "/api/admin/notifications/retry", {}, owner));
    expect((await r.json()).requeued).toBeGreaterThan(0);
    await processOutbox();
    expect((await rowsFor(o.orderNumber)).rows.every((x) => x.status === "SENT")).toBe(true);
  });
  it("marks messages skipped (not failed) when a channel is not set up any more", async () => {
    const o = await mkOrder();
    await db.execute(sql`DELETE FROM store_settings WHERE key = 'notify.secrets'`);
    await processOutbox();
    const rows = (await rowsFor(o.orderNumber)).rows;
    expect(rows.filter((r) => r.channel === "WHATSAPP").every((r) => r.status === "SKIPPED" && /not set up/.test(r.lastError ?? ""))).toBe(true);
    expect(rows.filter((r) => r.channel === "EMAIL").every((r) => r.status === "SENT")).toBe(true);
  });
  it("two workers never send the same message twice", async () => {
    await mkOrder();
    const [a, b] = await Promise.all([processOutbox(), processOutbox()]);
    expect(a.sent + b.sent).toBe(4);
    expect(inbox.length).toBe(2);
    expect(metaCalls.length).toBe(2);
  });
  it("the scheduler endpoint is off without CRON_SECRET and checks it when set", async () => {
    delete process.env.CRON_SECRET;
    expect((await jobRoute(req("POST", "/api/jobs/notifications"))).status).toBe(404);
    process.env.CRON_SECRET = "cron-secret-1";
    expect((await jobRoute(req("POST", "/api/jobs/notifications", undefined, undefined, { authorization: "Bearer wrong-secret-1" }))).status).toBe(401);
    await mkOrder();
    const ok = await jobRoute(req("POST", "/api/jobs/notifications", undefined, undefined, { authorization: "Bearer cron-secret-1" }));
    expect(ok.status).toBe(200);
    expect((await ok.json()).sent).toBe(4);
    delete process.env.CRON_SECRET;
  });
});

describe("WhatsApp webhook", () => {
  it("answers Meta's verification only with the right token", async () => {
    const q = (t: string) => hookGet(new Request(`http://${HOST}/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=${t}&hub.challenge=12345`));
    const ok = await q("verify-me");
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe("12345");
    expect((await q("wrong")).status).toBe(403);
  });
  it("rejects missing or forged signatures and does not touch any order", async () => {
    const o = await mkOrder();
    const body = reply("923001234567", `CANCEL:${o.orderNumber}`);
    expect((await hook(body, "sha256=" + "0".repeat(64))).status).toBe(401);
    expect((await hook(body, signed(JSON.stringify(body), "wrong-secret"))).status).toBe(401);
    expect((await rowsFor(o.orderNumber)).o.status).toBe("PENDING");
  });
  it("Confirm marks the order confirmed by the customer; replays are ignored", async () => {
    const o = await mkOrder();
    const body = reply("923001234567", `CONFIRM:${o.orderNumber}`);
    expect((await hook(body)).status).toBe(200);
    expect((await hook(body)).status).toBe(200);
    const { o: row } = await rowsFor(o.orderNumber);
    expect(row.whatsappState).toBe("CONFIRMED_BY_CUSTOMER");
    expect(row.status).toBe("PENDING");
    const hist = await db.execute(sql`select count(*)::int as n from order_status_history where order_id = ${row.id} and note like '%confirmed the order on WhatsApp%'`);
    expect(hist.rows[0]).toMatchObject({ n: 1 });
  });
  it("Cancel cancels a pending order and returns stock", async () => {
    const o = await mkOrder({}, 3);
    expect((await db.select().from(productVariants).where(eq(productVariants.id, o.v.id)))[0].stock).toBe(7);
    await hook(reply("923001234567", `CANCEL:${o.orderNumber}`));
    const { o: row } = await rowsFor(o.orderNumber);
    expect(row).toMatchObject({ status: "CANCELLED", whatsappState: "CANCELLED_BY_CUSTOMER" });
    expect((await db.select().from(productVariants).where(eq(productVariants.id, o.v.id)))[0].stock).toBe(10);
  });
  it("Cancel does not cancel an order staff already confirmed", async () => {
    const o = await mkOrder();
    await move(o.orderNumber, { to: "CONFIRMED" });
    await hook(reply("923001234567", `CANCEL:${o.orderNumber}`));
    expect((await rowsFor(o.orderNumber)).o.status).toBe("CONFIRMED");
  });
  it("ignores replies from a different phone number and malformed payloads", async () => {
    const o = await mkOrder();
    await hook(reply("923999999999", `CANCEL:${o.orderNumber}`));
    await hook(reply("923001234567", "CANCEL:../../etc"));
    await hook(reply("923001234567", "HELLO"));
    expect((await rowsFor(o.orderNumber)).o).toMatchObject({ status: "PENDING", whatsappState: "REQUEST_PENDING" });
  });
  it("a failed-delivery status update marks the notification failed", async () => {
    const o = await mkOrder();
    await processOutbox();
    const wa = (await rowsFor(o.orderNumber)).rows.find((r) => r.channel === "WHATSAPP" && r.template === "order.placed")!;
    const body = { entry: [{ changes: [{ value: { statuses: [{ id: wa.providerMessageId, status: "failed", errors: [{ message: "Recipient not on WhatsApp" }] }] } }] }] };
    expect((await hook(body)).status).toBe(200);
    const after = (await db.select().from(notifications).where(eq(notifications.id, wa.id)))[0];
    expect(after).toMatchObject({ status: "FAILED", lastError: "Recipient not on WhatsApp" });
  });
  it("refuses everything when no app secret is saved", async () => {
    await db.execute(sql`DELETE FROM store_settings WHERE key = 'notify.secrets'`);
    expect((await hook(reply("923001234567", "CONFIRM:X-1"))).status).toBe(401);
  });
});

describe("defaults", () => {
  it("everything is off until the Owner turns it on", () => {
    const d = defaultConfig();
    expect(d.email.enabled).toBe(false);
    expect(d.whatsapp.enabled).toBe(false);
  });
});
