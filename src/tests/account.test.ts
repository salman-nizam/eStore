import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db, pool } from "@/lib/db";
import { addresses, users } from "@/db/schema";
import { hashPassword } from "@/lib/auth/password";
import { POST as login } from "@/app/api/auth/login/route";
import { GET as me } from "@/app/api/auth/me/route";
import { PATCH as patchProfile } from "@/app/api/account/profile/route";
import { PUT as putContact } from "@/app/api/account/contact/route";
import { PUT as putPassword } from "@/app/api/account/password/route";
import { GET as listAddr, POST as postAddr } from "@/app/api/account/addresses/route";
import { PUT as putAddr, DELETE as delAddr } from "@/app/api/account/addresses/[id]/route";

const HOST = "localhost:3000";
let n = 0;
const uniq = () => `${Date.now().toString(36)}${++n}`;
let ipN = 0;

const req = (method: string, path: string, body?: unknown, cookie?: string, extra: Record<string, string> = {}) =>
  new Request(`http://${HOST}${path}`, {
    method,
    headers: { "content-type": "application/json", host: HOST, origin: `http://${HOST}`, "x-forwarded-for": `10.9.0.${++ipN}`, ...(cookie ? { cookie } : {}), ...extra },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const cookieOf = (res: Response) => (res.headers.get("set-cookie") ?? "").match(/ls_session=[^;]+/)![0];

async function signedInUser(password = "oldpassword1") {
  const email = `acct${uniq()}@example.com`;
  const mobile = "0345" + String(Math.floor(1000000 + Math.random() * 8999999));
  const [u] = await db.insert(users).values({ name: "Acct", email, mobile, passwordHash: await hashPassword(password) }).returning();
  const res = await login(req("POST", "/api/auth/login", { identifier: email, password }));
  return { id: u.id, email, mobile, cookie: cookieOf(res), password };
}
const addr = (over: Record<string, unknown> = {}) => ({
  recipientName: "Ali Khan", mobile: "0300 1234567", province: "Punjab", city: "Lahore", area: "Gulberg", line1: "House 5, Street 3", ...over,
});

beforeEach(async () => { await db.execute(sql`DELETE FROM rate_limit_buckets`); });
afterAll(() => pool.end());

describe("account access", () => {
  it("requires sign-in and blocks cross-site writes", async () => {
    expect((await listAddr(req("GET", "/api/account/addresses"))).status).toBe(401);
    expect((await patchProfile(req("PATCH", "/api/account/profile", { name: "x" }))).status).toBe(401);
    const u = await signedInUser();
    expect((await patchProfile(req("PATCH", "/api/account/profile", { name: "x" }, u.cookie, { origin: "https://evil.example" }))).status).toBe(403);
  });
});

describe("profile and contact details", () => {
  it("updates the name", async () => {
    const u = await signedInUser();
    expect((await patchProfile(req("PATCH", "/api/account/profile", { name: "  New Name " }, u.cookie))).status).toBe(200);
    const who = await (await me(req("GET", "/api/auth/me", undefined, u.cookie))).json();
    expect(who.user.name).toBe("New Name");
    expect((await patchProfile(req("PATCH", "/api/account/profile", { name: "  " }, u.cookie))).status).toBe(400);
  });

  it("changes email and mobile without asking for a password, normalising both", async () => {
    const u = await signedInUser();
    const body = { email: `New${uniq()}@Example.com`, mobile: "+92 301 5551234" };
    const ok = await putContact(req("PUT", "/api/account/contact", body, u.cookie));
    expect(ok.status).toBe(200);
    const [row] = await db.select().from(users).where(eq(users.id, u.id));
    expect(row.email).toBe(body.email.toLowerCase());
    expect(row.mobile).toBe("03015551234");
  });

  it("lets you drop one channel but not both, and rejects another account's email/mobile", async () => {
    const u = await signedInUser();
    const other = await signedInUser();
    const drop = await putContact(req("PUT", "/api/account/contact", { email: u.email, mobile: "" }, u.cookie));
    expect(drop.status).toBe(200);
    expect((await db.select().from(users).where(eq(users.id, u.id)))[0].mobile).toBeNull();
    expect((await putContact(req("PUT", "/api/account/contact", { email: "", mobile: "" }, u.cookie))).status).toBe(400);
    expect((await putContact(req("PUT", "/api/account/contact", { email: other.email, mobile: "" }, u.cookie))).status).toBe(409);
    expect((await putContact(req("PUT", "/api/account/contact", { email: u.email, mobile: "12345" }, u.cookie))).status).toBe(400);
    expect((await putContact(req("PUT", "/api/account/contact", { email: u.email, mobile: "" }))).status).toBe(401);
  });
});

describe("password change", () => {
  it("needs the current password, enforces length, signs out other sessions, keeps this one", async () => {
    const u = await signedInUser();
    const second = cookieOf(await login(req("POST", "/api/auth/login", { identifier: u.email, password: u.password })));
    expect((await putPassword(req("PUT", "/api/account/password", { currentPassword: "nope", newPassword: "brandnewpass1" }, u.cookie))).status).toBe(400);
    expect((await putPassword(req("PUT", "/api/account/password", { currentPassword: u.password, newPassword: "short" }, u.cookie))).status).toBe(400);

    expect((await putPassword(req("PUT", "/api/account/password", { currentPassword: u.password, newPassword: "brandnewpass1" }, u.cookie))).status).toBe(200);
    expect((await me(req("GET", "/api/auth/me", undefined, u.cookie))).status).toBe(200); // this browser stays signed in
    expect((await me(req("GET", "/api/auth/me", undefined, second))).status).toBe(401); // others are signed out
    expect((await login(req("POST", "/api/auth/login", { identifier: u.email, password: u.password }))).status).toBe(401);
    expect((await login(req("POST", "/api/auth/login", { identifier: u.email, password: "brandnewpass1" }))).status).toBe(200);
  });
});

describe("addresses", () => {
  it("validates input", async () => {
    const u = await signedInUser();
    for (const bad of [addr({ province: "Narnia" }), addr({ mobile: "123" }), addr({ line1: "x" }), addr({ city: "" })]) {
      expect((await postAddr(req("POST", "/api/account/addresses", bad, u.cookie))).status).toBe(400);
    }
  });

  it("first address becomes default; choosing a new default unsets the old; deleting the default promotes another", async () => {
    const u = await signedInUser();
    const a = (await (await postAddr(req("POST", "/api/account/addresses", addr({ city: "Lahore" }), u.cookie))).json()).address;
    expect(a.isDefault).toBe(true);
    expect(a.mobile).toBe("03001234567");
    const b = (await (await postAddr(req("POST", "/api/account/addresses", addr({ city: "Karachi", province: "Sindh" }), u.cookie))).json()).address;
    expect(b.isDefault).toBe(false);
    const c = (await (await postAddr(req("POST", "/api/account/addresses", addr({ city: "Multan", isDefault: true }), u.cookie))).json()).address;
    expect(c.isDefault).toBe(true);

    let list = (await (await listAddr(req("GET", "/api/account/addresses", undefined, u.cookie))).json()).addresses;
    expect(list.filter((x: { isDefault: boolean }) => x.isDefault)).toHaveLength(1);
    expect(list[0].id).toBe(c.id); // default first

    expect((await delAddr(req("DELETE", `/api/account/addresses/${c.id}`, undefined, u.cookie), ctx(c.id))).status).toBe(200);
    list = (await (await listAddr(req("GET", "/api/account/addresses", undefined, u.cookie))).json()).addresses;
    expect(list).toHaveLength(2);
    expect(list.filter((x: { isDefault: boolean }) => x.isDefault)).toHaveLength(1);

    const edited = await putAddr(req("PUT", `/api/account/addresses/${a.id}`, addr({ city: "Lahore Cantt", isDefault: true }), u.cookie), ctx(a.id));
    expect((await edited.json()).address).toMatchObject({ city: "Lahore Cantt", isDefault: true });
    list = (await (await listAddr(req("GET", "/api/account/addresses", undefined, u.cookie))).json()).addresses;
    expect(list.filter((x: { isDefault: boolean }) => x.isDefault)).toHaveLength(1);
  });

  it("keeps one customer's addresses private from another", async () => {
    const a = await signedInUser();
    const b = await signedInUser();
    const mine = (await (await postAddr(req("POST", "/api/account/addresses", addr(), a.cookie))).json()).address;
    expect((await putAddr(req("PUT", `/api/account/addresses/${mine.id}`, addr({ city: "Hacked" }), b.cookie), ctx(mine.id))).status).toBe(404);
    expect((await delAddr(req("DELETE", `/api/account/addresses/${mine.id}`, undefined, b.cookie), ctx(mine.id))).status).toBe(404);
    expect((await (await listAddr(req("GET", "/api/account/addresses", undefined, b.cookie))).json()).addresses).toEqual([]);
    const [row] = await db.select().from(addresses).where(eq(addresses.id, mine.id));
    expect(row.city).toBe("Lahore");
  });

  it("limits saved addresses to 10", async () => {
    const u = await signedInUser();
    for (let i = 0; i < 10; i++) expect((await postAddr(req("POST", "/api/account/addresses", addr({ city: "C" + i }), u.cookie))).status).toBe(201);
    expect((await postAddr(req("POST", "/api/account/addresses", addr(), u.cookie))).status).toBe(409);
  });

  it("the database refuses two default addresses for one user", async () => {
    const u = await signedInUser();
    const row = { userId: u.id, recipientName: "A", mobile: "03001234567", province: "Punjab", city: "L", area: "A", line1: "line one", isDefault: true };
    await db.insert(addresses).values(row);
    await expect(db.insert(addresses).values(row)).rejects.toThrow();
  });
});
