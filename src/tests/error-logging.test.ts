import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import type { AddressInfo } from "net";
import { eq, sql } from "drizzle-orm";
import { SMTPServer } from "smtp-server";

process.env.SECRETS_KEY_FILE = path.join(mkdtempSync(path.join(tmpdir(), "sk-")), "secrets.key");
process.env.APP_URL = "https://shop.example.test";
process.env.VITEST_QUIET_LOGS = "1";

import { db, pool } from "@/lib/db";
import { errorLogs, users } from "@/db/schema";
import { createSession } from "@/lib/auth/sessions";
import { hashPassword } from "@/lib/auth/password";
import { captureError, fingerprintOf, safeMessage, settleAlerts, alertRecipient } from "@/lib/error-log";
import { redact } from "@/lib/log";
import { adminRoute } from "@/lib/admin/route";
import { purgeStale } from "@/lib/maintenance/purge";
import { setSetting } from "@/lib/settings";
import { POST as clientErr } from "@/app/api/client-error/route";
import { PUT as putSettings, GET as getSettings } from "@/app/api/admin/errors/settings/route";
import { POST as testAlert } from "@/app/api/admin/errors/test/route";
import { POST as resolveRoute } from "@/app/api/admin/errors/[id]/resolve/route";
import { POST as createStaffRoute } from "@/app/api/admin/staff/route";

const HOST = "localhost:3000";
let owner = "", ownerEmail = "", smtp: SMTPServer, ipN = 0, n = 0;
const inbox: string[] = [];
const uniq = () => `${Date.now().toString(36)}${++n}`;
const req = (method: string, p: string, body?: unknown, cookie?: string) =>
  new Request(`http://${HOST}${p}`, { method, headers: { "content-type": "application/json", host: HOST, origin: `http://${HOST}`, "x-forwarded-for": `10.9.0.${++ipN}`, ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
const rows = () => db.select().from(errorLogs);
const mails = async () => { await settleAlerts(); await new Promise((r) => setTimeout(r, 250)); return inbox.length; };
const cap = (e: unknown, route = "/api/x") => captureError(e, { source: "api", route, method: "GET" });

beforeAll(async () => {
  smtp = new SMTPServer({ authOptional: true, disabledCommands: ["STARTTLS", "AUTH"], onData(stream, _s, cb) { const ch: Buffer[] = []; stream.on("data", (c) => ch.push(c)); stream.on("end", () => { inbox.push(Buffer.concat(ch).toString("utf8")); cb(); }); } });
  await new Promise<void>((r) => smtp.listen(0, "127.0.0.1", r));
  process.env.SMTP_HOST = "127.0.0.1";
  process.env.SMTP_PORT = String((smtp.server.address() as AddressInfo).port);
  process.env.EMAIL_FROM = "alerts@shop.test";
  await db.execute(sql`DELETE FROM store_settings WHERE key LIKE 'notify.%' OR key = 'errors.alerts'`);
  ownerEmail = `own${uniq()}@x.com`;
  const [o] = await db.insert(users).values({ role: "OWNER", name: "O", email: ownerEmail, passwordHash: await hashPassword("password123") }).returning();
  owner = `ls_session=${(await createSession(o.id)).token}`;
});
beforeEach(async () => { await settleAlerts(); await new Promise((r) => setTimeout(r, 250)); inbox.length = 0; await db.execute(sql`DELETE FROM error_logs; DELETE FROM rate_limit_buckets; DELETE FROM store_settings WHERE key = 'errors.alerts'`); });
afterAll(async () => { delete process.env.SMTP_HOST; await new Promise((r) => smtp.close(() => r(null))); await pool.end(); });

describe("log helpers", () => {
  it("masks secrets by key name and cuts long values", () => {
    const out = redact({ password: "p", nested: { apiToken: "t", ok: "fine" }, cookie: "c", note: "x".repeat(900) }) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(out.password).toBe("[hidden]"); expect(out.nested.apiToken).toBe("[hidden]"); expect(out.cookie).toBe("[hidden]");
    expect(out.nested.ok).toBe("fine"); expect(out.note.length).toBeLessThan(510);
  });
  it("drops query parameters from database error messages (they hold customer data)", () => {
    expect(safeMessage(new Error('Failed query: select 1 where email = $1\nparams: bob@example.com'))).toBe("Failed query: select 1 where email = $1");
  });
  it("treats the same problem with different numbers/ids as one", () => {
    const c = { source: "api" as const, route: "/r" };
    expect(fingerprintOf("E", "order 12 missing", c)).toBe(fingerprintOf("E", "order 98 missing", c));
    expect(fingerprintOf("E", "order 12 missing", c)).not.toBe(fingerprintOf("E", "other", c));
  });
});

describe("capture and alert", () => {
  it("counts a repeated error once and emails the owner only once", async () => {
    for (let i = 0; i < 3; i++) await cap(new Error("boom 5"));
    const r = await rows();
    expect(r).toHaveLength(1); expect(r[0].count).toBe(3); expect(r[0].status).toBe("OPEN");
    expect(await mails()).toBe(1);
    expect(inbox[0]).toContain(ownerEmail); // falls back to the owner's login email
    expect(inbox[0]).toMatch(/boom/); expect(inbox[0]).toContain("/admin/errors");
  });
  it("emails again after an hour for the same problem, and at once for a different one", async () => {
    await cap(new Error("first")); await mails();
    await db.execute(sql`UPDATE error_logs SET last_alerted_at = now() - interval '2 hours'`);
    await cap(new Error("first")); await cap(new Error("second"));
    expect(await mails()).toBe(3);
  });
  it("never puts query parameters in the email", async () => {
    await cap(new Error("Failed query: select * from users where email = $1\nparams: secret.person@example.com"));
    await mails();
    expect(inbox[0]).not.toContain("secret.person@example.com");
  });
  it("stops at the hourly cap", async () => {
    await db.execute(sql`INSERT INTO rate_limit_buckets (key, count, window_start) VALUES ('error-alert-global', 20, now())`);
    await cap(new Error("storm"));
    expect(await mails()).toBe(0);
    expect(await rows()).toHaveLength(1); // still recorded
  });
  it("sends to the address saved in Notifications when there is one", async () => {
    await setSetting("notify.config", { email: { enabled: false, host: "", port: 587, secure: false, user: "", fromName: "", fromEmail: "" }, whatsapp: { enabled: false, confirmButtons: false, phoneNumberId: "", apiVersion: "v21.0", templates: {} }, owner: { alertEmail: "boss@shop.test", alertWhatsapp: "" }, events: {} });
    expect(await alertRecipient()).toBe("boss@shop.test");
    await cap(new Error("to boss"));
    await mails();
    expect(inbox[0]).toContain("boss@shop.test");
    await db.execute(sql`DELETE FROM store_settings WHERE key = 'notify.config'`);
  });
  it("browser errors are listed but never emailed", async () => {
    await captureError(new Error("ui broke"), { source: "client", route: "/p" });
    expect(await mails()).toBe(0);
    expect(await rows()).toHaveLength(1);
  });
  it("never throws, even for odd input", async () => {
    await expect(cap(null)).resolves.toBeUndefined();
    await expect(cap({ weird: true })).resolves.toBeUndefined();
    await expect(cap("a string")).resolves.toBeUndefined();
  });
  it("is silent when the owner turns alerts off, and still records", async () => {
    expect((await putSettings(req("PUT", "/api/admin/errors/settings", { enabled: false }, owner))).status).toBe(200);
    expect((await (await getSettings(req("GET", "/api/admin/errors/settings", undefined, owner))).json()).enabled).toBe(false);
    await cap(new Error("quiet"));
    expect(await mails()).toBe(0);
    expect(await rows()).toHaveLength(1);
    const a = await db.execute(sql`select 1 from audit_logs where action = 'errors.alerts'`);
    expect(a.rowCount).toBe(1);
  });
});

describe("routes", () => {
  it("a crashing admin route answers 500 'Server error', records it and emails", async () => {
    const res = await adminRoute(req("GET", "/api/admin/crash", undefined, owner), async () => { throw new TypeError("kaboom"); });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Server error" }); // no details leak to the browser
    const r = await rows();
    expect(r[0]).toMatchObject({ source: "api", route: "/api/admin/crash", method: "GET", name: "TypeError" });
    expect(await mails()).toBe(1);
  });
  it("a normal service error is not an 'error'", async () => {
    const { ServiceError } = await import("@/lib/errors");
    const res = await adminRoute(req("GET", "/api/admin/x", undefined, owner), async () => { throw new ServiceError(409, "Out of stock"); });
    expect(res.status).toBe(409);
    expect(await rows()).toHaveLength(0);
  });
  it("only the Owner can use the Errors tools", async () => {
    const s = await (await createStaffRoute(req("POST", "/api/admin/staff", { name: "S", email: `s${uniq()}@example.com`, password: "a-long-staff-pass-1", permissions: ["orders.view"] }, owner))).json();
    const staff = `ls_session=${(await createSession(s.id)).token}`;
    await cap(new Error("x"));
    const id = (await rows())[0].id;
    expect((await putSettings(req("PUT", "/api/admin/errors/settings", { enabled: false }, staff))).status).toBe(403);
    expect((await testAlert(req("POST", "/api/admin/errors/test", {}, staff))).status).toBe(403);
    expect((await resolveRoute(req("POST", `/api/admin/errors/${id}/resolve`, {}, staff), { params: Promise.resolve({ id }) })).status).toBe(403);
    expect((await putSettings(req("PUT", "/api/admin/errors/settings", { enabled: "no" }, owner))).status).toBe(400);
  });
  it("the test button sends a clearly marked test email", async () => {
    const res = await testAlert(req("POST", "/api/admin/errors/test", {}, owner));
    expect(res.status).toBe(200);
    await mails();
    expect(inbox[0]).toMatch(/\[TEST\]/);
    expect(await rows()).toHaveLength(0);
  });
  it("resolve closes it and a recurrence reopens it", async () => {
    await cap(new Error("again")); await mails();
    const id = (await rows())[0].id;
    expect((await resolveRoute(req("POST", `/api/admin/errors/${id}/resolve`, {}, owner), { params: Promise.resolve({ id }) })).status).toBe(200);
    expect((await rows())[0].status).toBe("RESOLVED");
    await cap(new Error("again"));
    expect((await rows())[0]).toMatchObject({ status: "OPEN", count: 2 });
    expect((await resolveRoute(req("POST", `/api/admin/errors/nope/resolve`, {}, owner), { params: Promise.resolve({ id: "nope" }) })).status).toBe(404);
  });
  it("browser error endpoint records without emailing, truncates, and drops floods", async () => {
    const big = "m".repeat(5000);
    expect((await clientErr(req("POST", "/api/client-error", { message: big, stack: big, path: "/products?x=1" }))).status).toBe(200);
    const [r] = await rows();
    expect(r).toMatchObject({ source: "client", route: "/products", name: "BrowserError" });
    expect(r.message.length).toBeLessThanOrEqual(300);
    expect(await mails()).toBe(0);
    const cross = new Request(`http://${HOST}/api/client-error`, { method: "POST", headers: { host: HOST, origin: "http://evil.test" }, body: "{}" });
    expect((await clientErr(cross)).status).toBe(403);
    const same = new Request(`http://${HOST}/api/client-error`, { method: "POST", headers: { host: HOST, origin: `http://${HOST}`, "x-forwarded-for": "10.77.7.7" }, body: JSON.stringify({ message: "f" }) });
    for (let i = 0; i < 12; i++) await clientErr(same.clone());
    expect((await clientErr(same.clone())).status).toBe(200); // still 200 but ignored
    expect((await db.select().from(errorLogs).where(eq(errorLogs.message, "f")))[0].count).toBeLessThanOrEqual(10);
  });
});

describe("housekeeping", () => {
  it("removes entries not seen for 90 days and keeps recent ones", async () => {
    await cap(new Error("old")); await cap(new Error("new"));
    await db.execute(sql`UPDATE error_logs SET last_seen_at = now() - interval '100 days' WHERE message = 'old'`);
    const r = await purgeStale();
    expect(r.errorLogs).toBe(1);
    expect((await rows()).map((x) => x.message)).toEqual(["new"]);
    await mails();
  });
});

