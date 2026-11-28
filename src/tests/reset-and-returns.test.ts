import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SMTPServer } from "smtp-server";
import type { AddressInfo } from "net";
import { eq, sql } from "drizzle-orm";
import { db, pool } from "@/lib/db";
import { addresses, passwordResetTokens, sessions, users } from "@/db/schema";
import { hashPassword } from "@/lib/auth/password";
import { consumeReset, prepareReset } from "@/lib/auth/reset";
import { createSession, validateSession } from "@/lib/auth/sessions";
import { sendEmail } from "@/lib/email/send";
import { POST as forgot } from "@/app/api/auth/forgot/route";
import { POST as reset } from "@/app/api/auth/reset/route";
import { POST as login } from "@/app/api/auth/login/route";
import { getReturnContact } from "@/lib/store-contact";

const HOST = "localhost:3000";
let ipN = 0;
let n = 0;
const uniq = () => `${Date.now().toString(36)}${++n}`;
const req = (path: string, body: unknown) =>
  new Request(`http://${HOST}${path}`, { method: "POST", headers: { "content-type": "application/json", host: HOST, origin: `http://${HOST}`, "x-forwarded-for": `10.8.0.${++ipN}` }, body: JSON.stringify(body) });

const inbox: string[] = [];
let smtp: SMTPServer;

beforeAll(async () => {
  smtp = new SMTPServer({
    authOptional: true,
    disabledCommands: ["STARTTLS", "AUTH"],
    onData(stream, _session, cb) {
      const chunks: Buffer[] = [];
      stream.on("data", (c) => chunks.push(c));
      stream.on("end", () => { inbox.push(Buffer.concat(chunks).toString("utf8")); cb(); });
    },
  });
  await new Promise<void>((r) => smtp.listen(0, "127.0.0.1", r));
  process.env.SMTP_HOST = "127.0.0.1";
  process.env.SMTP_PORT = String((smtp.server.address() as AddressInfo).port);
  process.env.EMAIL_FROM = "Shop <no-reply@shop.test>";
  process.env.APP_URL = "https://shop.example.test";
});
beforeEach(async () => { inbox.length = 0; await db.execute(sql`DELETE FROM rate_limit_buckets`); });
afterAll(async () => { await new Promise((r) => smtp.close(() => r(null))); await pool.end(); });

const mkUser = async (over: Partial<typeof users.$inferInsert> = {}) => {
  const email = `reset${uniq()}@example.com`;
  const [u] = await db.insert(users).values({ name: "Reset Me", email, passwordHash: await hashPassword("oldpassword1"), ...over }).returning();
  return { ...u, email: u.email! };
};
// Decode quoted-printable (soft line breaks and =3D) before reading the link.
// Background sends from earlier tests can still arrive, so always pick the mail addressed to this user.
const lastMailTo = (email: string) => [...inbox].reverse().find((m) => m.includes(`To: ${email}`))!;
const tokenFromMail = (mail: string) => mail.replace(/=\r?\n/g, "").replace(/=3D/g, "=").match(/reset-password\?token=([A-Za-z0-9_-]+)/)![1];

describe("password reset", () => {
  it("emails a link built from APP_URL over real SMTP, and stores only a hash of the token", async () => {
    const u = await mkUser();
    const deliver = await prepareReset(u.email.toUpperCase());
    expect(deliver).not.toBeNull();
    await deliver!();
    expect(inbox.filter((m) => m.includes(`To: ${u.email}`))).toHaveLength(1);
    expect(lastMailTo(u.email)).toContain("https://shop.example.test/reset-password?token=");
    const token = tokenFromMail(lastMailTo(u.email));
    const rows = await db.select().from(passwordResetTokens).where(eq(passwordResetTokens.userId, u.id));
    expect(rows).toHaveLength(1);
    expect(rows[0].tokenHash).not.toContain(token);
    expect(rows[0].tokenHash).toHaveLength(64);
  });

  it("sends nothing for unknown emails, mobile numbers, malformed input and disabled accounts", async () => {
    const disabled = await mkUser({ status: "DISABLED" });
    expect(await prepareReset("nobody@example.com")).toBeNull();
    expect(await prepareReset("0300 1234567")).toBeNull();
    expect(await prepareReset("not-an-email@")).toBeNull();
    expect(await prepareReset(disabled.email)).toBeNull();
    expect(inbox).toHaveLength(0);
  });

  it("sets the new password once, signs out every session, and the old password stops working", async () => {
    const u = await mkUser();
    const { token: sessionToken } = await createSession(u.id);
    await (await prepareReset(u.email))!();
    const token = tokenFromMail(lastMailTo(u.email));

    expect(await consumeReset(token, "brandnewpass1")).toBe(true);
    expect(await validateSession(sessionToken)).toBeNull();
    expect(await db.select().from(sessions).where(eq(sessions.userId, u.id))).toHaveLength(0);
    expect((await login(req("/api/auth/login", { identifier: u.email, password: "oldpassword1" }))).status).toBe(401);
    expect((await login(req("/api/auth/login", { identifier: u.email, password: "brandnewpass1" }))).status).toBe(200);
    expect(await consumeReset(token, "anotherpass123")).toBe(false); // single use
  });

  it("rejects expired and superseded tokens", async () => {
    const u = await mkUser();
    await (await prepareReset(u.email))!();
    const first = tokenFromMail(lastMailTo(u.email));
    await (await prepareReset(u.email))!();
    const second = tokenFromMail(lastMailTo(u.email));
    expect(await consumeReset(first, "brandnewpass1")).toBe(false); // replaced by the newer link
    await db.execute(sql`UPDATE password_reset_tokens SET expires_at = now() - interval '1 minute' WHERE user_id = ${u.id}`);
    expect(await consumeReset(second, "brandnewpass1")).toBe(false);
    expect(await consumeReset("x".repeat(43), "brandnewpass1")).toBe(false);
  });

  it("API answers identically for known and unknown emails, and rate-limits", async () => {
    const u = await mkUser();
    const a = await forgot(req("/api/auth/forgot", { identifier: u.email }));
    const b = await forgot(req("/api/auth/forgot", { identifier: "ghost@example.com" }));
    expect(a.status).toBe(200);
    expect(await a.json()).toEqual(await b.json());
    await new Promise((r) => setTimeout(r, 300)); // email is sent after the response
    expect(inbox.filter((m) => m.includes(`To: ${u.email}`)).length).toBeGreaterThanOrEqual(1);
    expect(inbox.some((m) => m.includes("ghost@example.com"))).toBe(false);
    const codes: number[] = [];
    for (let i = 0; i < 5; i++) codes.push((await forgot(req("/api/auth/forgot", { identifier: u.email }))).status);
    expect(codes).toContain(429);
  });

  it("reset API validates the password, rejects bad tokens, and works end to end", async () => {
    const u = await mkUser();
    await (await prepareReset(u.email))!();
    const token = tokenFromMail(lastMailTo(u.email));
    expect((await reset(req("/api/auth/reset", { token, password: "short" }))).status).toBe(400);
    expect((await reset(req("/api/auth/reset", { token: "y".repeat(40), password: "brandnewpass1" }))).status).toBe(400);
    expect((await reset(req("/api/auth/reset", { token, password: "brandnewpass1" }))).status).toBe(200);
    expect((await reset(req("/api/auth/reset", { token, password: "brandnewpass2" }))).status).toBe(400);
  });
});

describe("email sending", () => {
  it("prints to the log in development when SMTP is not configured, and refuses in production", async () => {
    const saved = process.env.SMTP_HOST;
    delete process.env.SMTP_HOST;
    expect((await sendEmail({ to: "a@b.co", subject: "s", text: "t" })).mode).toBe("console");
    const env = process.env as Record<string, string>;
    const nodeEnv = env.NODE_ENV;
    env.NODE_ENV = "production";
    await expect(sendEmail({ to: "a@b.co", subject: "s", text: "t" })).rejects.toThrow(/not configured/);
    env.NODE_ENV = nodeEnv;
    process.env.SMTP_HOST = saved;
  });
});

describe("return address", () => {
  it("is the Owner's default address plus the Owner's contact details", async () => {
    // Users with audit history cannot be deleted (the audit log is append-only), so demote earlier owners instead.
    await db.update(users).set({ role: "STAFF" }).where(eq(users.role, "OWNER"));
    expect(await getReturnContact()).toBeNull();
    const [o] = await db.insert(users).values({ role: "OWNER", name: "The Owner", email: `own${uniq()}@x.com`, mobile: "03001112223", passwordHash: "x" }).returning();
    expect((await getReturnContact())!.address).toBeNull();
    const base = { userId: o.id, recipientName: "Store", mobile: "03001112223", province: "Punjab", area: "Gulberg", line1: "Shop 4, Main Road" };
    await db.insert(addresses).values({ ...base, city: "Faisalabad", isDefault: false });
    await db.insert(addresses).values({ ...base, city: "Lahore", isDefault: true });
    const c = (await getReturnContact())!;
    expect(c.address).toMatchObject({ city: "Lahore", line1: "Shop 4, Main Road" });
    expect(c).toMatchObject({ name: "The Owner", mobile: "03001112223" });
  });
});
