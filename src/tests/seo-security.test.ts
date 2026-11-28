import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readdirSync, statSync } from "fs";
import path from "path";
import { eq, sql } from "drizzle-orm";
import { db, pool } from "@/lib/db";
import { carts, categories, products, sessions, users } from "@/db/schema";
import { createSession } from "@/lib/auth/sessions";
import { hashPassword } from "@/lib/auth/password";
import { seed } from "../../scripts/seed";
import { POST as createP } from "@/app/api/admin/products/route";
import { POST as createCat } from "@/app/api/admin/categories/route";
import { PUT as putCat } from "@/app/api/admin/categories/[id]/route";
import sitemap from "@/app/sitemap";
import robots from "@/app/robots";
import nextConfig from "../../next.config";
import { purgeStale } from "@/lib/maintenance/purge";
import { POST as maint } from "@/app/api/jobs/maintenance/route";
import { GET as health } from "@/app/api/health/route";

const HOST = "localhost:3000";
let owner = "", ownerId = "", n = 0;
const uniq = () => `${Date.now().toString(36)}${++n}`;
const req = (method: string, p: string, body?: unknown, cookie?: string) =>
  new Request(`http://${HOST}${p}`, { method, headers: { "content-type": "application/json", host: HOST, origin: `http://${HOST}`, ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });

beforeAll(async () => {
  process.env.APP_URL = "https://shop.example.pk";
  await seed(process.env.DATABASE_URL!);
  const [o] = await db.insert(users).values({ role: "OWNER", name: "O", email: `o${uniq()}@x.com`, passwordHash: await hashPassword("password123") }).returning();
  ownerId = o.id; owner = `ls_session=${(await createSession(o.id)).token}`;
});
afterAll(() => pool.end());

describe("search engine files", () => {
  it("robots.txt keeps private areas out and points at the sitemap", () => {
    const r = robots();
    const rule = (Array.isArray(r.rules) ? r.rules[0] : r.rules) as { disallow: string[] };
    for (const p of ["/admin", "/api/", "/account", "/cart", "/checkout", "/order/"]) expect(rule.disallow).toContain(p);
    expect(r.sitemap).toBe("https://shop.example.pk/sitemap.xml");
  });
  it("sitemap lists active products in visible categories only", async () => {
    const cat = await (await createCat(req("POST", "/api/admin/categories", { name: "Seo cat " + uniq() }, owner))).json();
    const mk = async (name: string, status: string) => (await (await createP(req("POST", "/api/admin/products", { name, categoryId: cat.id, status, variants: [{ sku: "SEO-" + uniq(), label: "std", price: 100, stock: 3 }] }, owner))).json());
    const live = await mk("Seo Live " + uniq(), "ACTIVE"), draft = await mk("Seo Draft " + uniq(), "DRAFT");
    const slug = async (id: string) => (await db.select().from(products).where(eq(products.id, id)))[0].slug;
    const urls = (await sitemap()).map((u) => u.url);
    expect(urls).toContain("https://shop.example.pk/");
    expect(urls).toContain("https://shop.example.pk/sale");
    expect(urls).toContain(`https://shop.example.pk/p/${await slug(live.id)}`);
    expect(urls).not.toContain(`https://shop.example.pk/p/${await slug(draft.id)}`);
    expect(urls.some((u) => u.endsWith(`/c/${cat.slug}`))).toBe(true);
    // switch the category off: its products leave the sitemap too
    expect((await putCat(req("PUT", "/x", { name: cat.name, isActive: false }, owner), { params: Promise.resolve({ id: cat.id }) })).status).toBe(200);
    const after = (await sitemap()).map((u) => u.url);
    expect(after).not.toContain(`https://shop.example.pk/p/${await slug(live.id)}`);
    expect(after.some((u) => u.endsWith(`/c/${cat.slug}`))).toBe(false);
  });
});

describe("security headers", () => {
  it("are sent on every page", async () => {
    const rules = await nextConfig.headers!();
    expect(rules[0].source).toBe("/:path*");
    const h = Object.fromEntries(rules[0].headers.map((x) => [x.key, x.value]));
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["X-Frame-Options"]).toBe("DENY");
    expect(h["Referrer-Policy"]).toBeTruthy();
    expect(h["Permissions-Policy"]).toContain("camera=()");
    expect(h["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
    expect(h["Content-Security-Policy"]).toContain("object-src 'none'");
    expect(h["Content-Security-Policy"]).toContain("default-src 'self'");
    expect(nextConfig.poweredByHeader).toBe(false);
  });
});

/** Every route that changes data must refuse a request that comes from another website (CSRF). */
describe("cross-site requests are refused on every write route", () => {
  const SKIP = [/\/api\/webhooks\//, /\/api\/jobs\//]; // these use their own secrets/signatures, not cookies
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = path.join(dir, f); return statSync(p).isDirectory() ? walk(p) : f === "route.ts" ? [p] : []; });
  const files = walk(path.resolve(__dirname, "../app/api")).filter((f) => !SKIP.some((s) => s.test(f.replace(/\\/g, "/"))));
  it("finds the routes", () => { expect(files.length).toBeGreaterThan(30); });
  for (const file of files) {
    const rel = file.replace(/\\/g, "/").split("/src/app/")[1];
    it(rel, async () => {
      const mod = await import(/* @vite-ignore */ file);
      const writes = ["POST", "PUT", "PATCH", "DELETE"].filter((m) => typeof mod[m] === "function");
      const params = new Proxy({}, { get: () => "00000000-0000-0000-0000-000000000000" });
      for (const m of writes) {
        const evil = new Request(`http://${HOST}/x`, { method: m, headers: { "content-type": "application/json", host: HOST, origin: "https://evil.example", cookie: owner }, body: "{}" });
        const res: Response = await mod[m](evil, { params: Promise.resolve(params) });
        expect(res.status, `${m} ${rel}`).toBe(403);
      }
    });
  }
});

describe("housekeeping", () => {
  it("removes only what nobody can use any more", async () => {
    const [u] = await db.insert(users).values({ role: "CUSTOMER", name: "C", email: `c${uniq()}@x.com`, passwordHash: "x" }).returning();
    await db.insert(sessions).values([{ id: "old-" + uniq(), userId: u.id, expiresAt: new Date(Date.now() - 86_400_000) }, { id: "new-" + uniq(), userId: u.id, expiresAt: new Date(Date.now() + 86_400_000) }]);
    await db.insert(carts).values([{ guestToken: "stale-" + uniq(), updatedAt: new Date(Date.now() - 40 * 86_400_000) }, { guestToken: "fresh-" + uniq() }]);
    const [{ users: before }] = (await db.execute(sql`SELECT count(*)::int AS users FROM users`)).rows as { users: number }[];
    const r = await purgeStale();
    expect(r.sessions).toBeGreaterThanOrEqual(1);
    expect(r.guestCarts).toBeGreaterThanOrEqual(1);
    expect((await db.select().from(sessions).where(eq(sessions.userId, u.id))).length).toBe(1); // the live session stays
    expect((await db.execute(sql`SELECT count(*)::int AS c FROM carts WHERE guest_token LIKE 'fresh-%'`)).rows[0]).toMatchObject({ c: 1 });
    expect((await db.execute(sql`SELECT count(*)::int AS users FROM users`)).rows[0]).toMatchObject({ users: before }); // people are never removed
    void ownerId; void categories;
  });
  it("the maintenance job needs CRON_SECRET and the right bearer token", async () => {
    const call = (auth?: string) => maint(new Request(`http://${HOST}/api/jobs/maintenance`, { method: "POST", headers: auth ? { authorization: auth } : {} }));
    delete process.env.CRON_SECRET;
    expect((await call("Bearer anything")).status).toBe(404);
    process.env.CRON_SECRET = "s".repeat(32);
    expect((await call()).status).toBe(401);
    expect((await call("Bearer wrong")).status).toBe(401);
    const ok = await call("Bearer " + "s".repeat(32));
    expect(ok.status).toBe(200);
    expect(Object.keys(await ok.json()).sort()).toEqual(["errorLogs","guestCarts", "rateLimits", "resetTokens", "sessions"]);
    delete process.env.CRON_SECRET;
  });
  it("the health check reports the database", async () => { expect(await (await health()).json()).toEqual({ status: "ok" }); });
});
