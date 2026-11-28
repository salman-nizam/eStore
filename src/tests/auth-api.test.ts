import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db, pool } from "@/lib/db";
import { sessions, users } from "@/db/schema";
import { POST as register } from "@/app/api/auth/register/route";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as logout } from "@/app/api/auth/logout/route";
import { GET as me } from "@/app/api/auth/me/route";
import { hashPassword } from "@/lib/auth/password";
import { validateSession } from "@/lib/auth/sessions";
import { hit } from "@/lib/rate-limit";

const HOST = "localhost:3000";
let ipCounter = 0;
let ip = "";

function post(path: string, body: unknown, cookie?: string, extra: Record<string, string> = {}) {
  return new Request(`http://${HOST}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", host: HOST, origin: `http://${HOST}`, "x-forwarded-for": ip, ...(cookie ? { cookie } : {}), ...extra },
    body: JSON.stringify(body),
  });
}
const cookieFrom = (res: Response) => {
  const raw = res.headers.get("set-cookie") ?? "";
  const m = raw.match(/ls_session=([^;]*)/);
  return m && m[1] ? `ls_session=${m[1]}` : undefined;
};

beforeEach(async () => {
  ip = `10.0.0.${++ipCounter}`; // fresh rate-limit bucket per test
  await db.execute(sql`DELETE FROM rate_limit_buckets`);
});
afterAll(() => pool.end());

describe("registration", () => {
  it("registers with email, sets an HttpOnly session cookie, stores only a hash", async () => {
    const res = await register(post("/api/auth/register", { name: "Ali", email: "Ali1@Example.com", password: "supersecret1" }));
    expect(res.status).toBe(201);
    const setCookie = res.headers.get("set-cookie")!;
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=lax/i);
    const token = cookieFrom(res)!.split("=")[1];
    const [row] = await db.select().from(sessions).where(eq(sessions.id, token));
    expect(row).toBeUndefined(); // raw token is never stored
    const [u] = await db.select().from(users).where(eq(users.email, "ali1@example.com"));
    expect(u.role).toBe("CUSTOMER");
    expect(u.passwordHash.startsWith("$argon2id$")).toBe(true);
    expect(u.passwordHash).not.toContain("supersecret1");
  });

  it("registers with mobile only and normalises it", async () => {
    const res = await register(post("/api/auth/register", { name: "Bilal", mobile: "+92 301 5550001", password: "supersecret1" }));
    expect(res.status).toBe(201);
    const [u] = await db.select().from(users).where(eq(users.mobile, "03015550001"));
    expect(u.name).toBe("Bilal");
  });

  it("rejects duplicates (including different mobile formats) with 409", async () => {
    await register(post("/api/auth/register", { name: "C", mobile: "0302 5550002", password: "supersecret1" }));
    const res = await register(post("/api/auth/register", { name: "C2", mobile: "+923025550002", password: "supersecret1" }));
    expect(res.status).toBe(409);
  });

  it("validates input with field errors", async () => {
    const res = await register(post("/api/auth/register", { name: "", password: "short" }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.fields.name).toBeTruthy();
    expect(body.fields.password).toBeTruthy();
    expect(body.fields.email).toBeTruthy();
  });

  it("cannot self-assign a role", async () => {
    await register(post("/api/auth/register", { name: "Sneaky", email: "sneaky@example.com", password: "supersecret1", role: "OWNER" }));
    const [u] = await db.select().from(users).where(eq(users.email, "sneaky@example.com"));
    expect(u.role).toBe("CUSTOMER");
  });
});

describe("login, me and logout", () => {
  beforeEach(async () => {
    await db.delete(users).where(eq(users.email, "login@example.com"));
    await db.insert(users).values({ name: "L", email: "login@example.com", mobile: "03035550003", passwordHash: await hashPassword("rightpassword") });
  });

  it("logs in by email or by mobile, then /me works and logout ends the session", async () => {
    for (const identifier of ["LOGIN@example.com", "0303 5550003"]) {
      const res = await login(post("/api/auth/login", { identifier, password: "rightpassword" }));
      expect(res.status).toBe(200);
      const cookie = cookieFrom(res)!;
      const who = await me(new Request(`http://${HOST}/api/auth/me`, { headers: { cookie } }));
      expect(who.status).toBe(200);
      expect((await who.json()).user.email).toBe("login@example.com");

      expect((await logout(post("/api/auth/logout", {}, cookie))).status).toBe(200);
      const after = await me(new Request(`http://${HOST}/api/auth/me`, { headers: { cookie } }));
      expect(after.status).toBe(401);
    }
  });

  it("gives the same error for wrong password and unknown user", async () => {
    const a = await login(post("/api/auth/login", { identifier: "login@example.com", password: "nope" }));
    const b = await login(post("/api/auth/login", { identifier: "ghost@example.com", password: "nope" }));
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(await a.json()).toEqual(await b.json());
    expect(cookieFrom(a)).toBeUndefined();
  });

  it("blocks disabled accounts and ends their sessions", async () => {
    const res = await login(post("/api/auth/login", { identifier: "login@example.com", password: "rightpassword" }));
    const token = cookieFrom(res)!.split("=")[1];
    expect(await validateSession(token)).not.toBeNull();
    await db.update(users).set({ status: "DISABLED" }).where(eq(users.email, "login@example.com"));
    expect(await validateSession(token)).toBeNull();
    const again = await login(post("/api/auth/login", { identifier: "login@example.com", password: "rightpassword" }));
    expect(again.status).toBe(401);
  });

  it("rejects expired sessions", async () => {
    const res = await login(post("/api/auth/login", { identifier: "login@example.com", password: "rightpassword" }));
    const token = cookieFrom(res)!.split("=")[1];
    await db.execute(sql`UPDATE sessions SET expires_at = now() - interval '1 minute'`);
    expect(await validateSession(token)).toBeNull();
  });

  it("extends a session that is past half its lifetime", async () => {
    const res = await login(post("/api/auth/login", { identifier: "login@example.com", password: "rightpassword" }));
    const token = cookieFrom(res)!.split("=")[1];
    await db.execute(sql`UPDATE sessions SET expires_at = now() + interval '1 day'`);
    await validateSession(token);
    const [{ days }] = (await db.execute<{ days: number }>(sql`SELECT extract(epoch from (max(expires_at) - now()))/86400 AS days FROM sessions`)).rows;
    expect(Number(days)).toBeGreaterThan(13);
  });

  it("rate-limits repeated failed logins for one account", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 10; i++) {
      statuses.push((await login(post("/api/auth/login", { identifier: "login@example.com", password: "bad" + i }))).status);
    }
    expect(statuses.slice(0, 8).every((s) => s === 401)).toBe(true);
    expect(statuses[8]).toBe(429);
    // even the right password is refused while limited
    const blocked = await login(post("/api/auth/login", { identifier: "login@example.com", password: "rightpassword" }));
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBeTruthy();
  });

  it("rejects cross-site POSTs", async () => {
    const res = await login(post("/api/auth/login", { identifier: "login@example.com", password: "rightpassword" }, undefined, { origin: "https://evil.example" }));
    expect(res.status).toBe(403);
  });
});

describe("rate limiter", () => {
  it("counts within a window and resets after it", async () => {
    const key = "t:" + Math.random();
    expect((await hit(key, 2, 60)).allowed).toBe(true);
    expect((await hit(key, 2, 60)).allowed).toBe(true);
    expect((await hit(key, 2, 60)).allowed).toBe(false);
    await db.execute(sql`UPDATE rate_limit_buckets SET window_start = now() - interval '2 minutes' WHERE key = ${key}`);
    expect((await hit(key, 2, 60)).allowed).toBe(true);
  });
});
