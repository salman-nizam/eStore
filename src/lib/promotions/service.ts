import { and, asc, desc, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { auditLogs, coupons } from "@/db/schema";
import { ServiceError, isUniqueViolation } from "@/lib/errors";
import type { Actor } from "@/lib/catalog/admin";
import { getSetting, setSetting } from "@/lib/settings";
import { best, evaluate, explain, type Promo } from "./pricing";

type Row = typeof coupons.$inferSelect;
const toPromo = (r: Row): Promo => ({ id: r.id, name: r.name, code: r.code, type: r.type, value: r.value, minOrderAmount: r.minOrderAmount, maxDiscount: r.maxDiscount, freeShipping: r.freeShipping, autoApply: r.autoApply, usageLimit: r.usageLimit, usedCount: r.usedCount, startsAt: r.startsAt, endsAt: r.endsAt, isActive: r.isActive });

export const normalizeCode = (c: string) => c.trim().toUpperCase();

export async function listPromotions() { return (await db.select().from(coupons).orderBy(desc(coupons.createdAt))).map(toPromo); }

export type Resolved = { promo: Promo | null; discount: number; freeShipping: boolean; message: string | null };

/**
 * Chooses the promotion for a cart: the best of the automatic offers and the code the customer typed (if any).
 * One promotion per order. Reads only; the checkout transaction claims the usage.
 */
export async function resolvePromotion(subtotal: number, shipping: number, code?: string | null): Promise<Resolved> {
  const now = new Date();
  const autos = (await db.select().from(coupons).where(and(eq(coupons.autoApply, true), eq(coupons.isActive, true))).orderBy(asc(coupons.createdAt))).map(toPromo);
  let entered: Promo | null = null, message: string | null = null;
  const c = code ? normalizeCode(code) : "";
  if (c) {
    const [row] = await db.select().from(coupons).where(eq(coupons.code, c));
    if (!row || row.autoApply) message = "This code is not valid";
    else {
      entered = toPromo(row);
      const ev = evaluate(entered, subtotal, shipping, now);
      if (!ev.ok) { message = explain(ev); entered = null; }
      else if (ev.saving === 0) { message = "This code does not reduce this order"; entered = null; }
    }
  }
  const top = best([...(entered ? [entered] : []), ...autos], subtotal, shipping, now);
  if (!top) return { promo: null, discount: 0, freeShipping: false, message };
  if (entered && top.promo.id !== entered.id) message = "A better offer was applied automatically instead of your code";
  return { promo: top.promo, discount: top.ev.discount, freeShipping: top.ev.freeShipping, message };
}

/** Inside the checkout transaction: take one use of the promotion, refusing if the limit was just reached. */
export async function claimUse(tx: Pick<typeof db, "update">, id: string) {
  const [r] = await tx.update(coupons).set({ usedCount: sql`${coupons.usedCount} + 1` }).where(and(eq(coupons.id, id), sql`(${coupons.usageLimit} IS NULL OR ${coupons.usedCount} < ${coupons.usageLimit})`)).returning({ id: coupons.id });
  if (!r) throw new ServiceError(409, "That offer has just been fully used. Please review your total and try again.");
}
export async function releaseUse(tx: Pick<typeof db, "update">, id: string | null) {
  if (id) await tx.update(coupons).set({ usedCount: sql`greatest(${coupons.usedCount} - 1, 0)` }).where(eq(coupons.id, id));
}

// ───────────── Admin ─────────────

export type PromoInput = {
  name: string; code: string | null; type: "PERCENT" | "FIXED" | "FREE_SHIPPING"; value: number; minOrderAmount: number; maxDiscount: number | null;
  freeShipping: boolean; autoApply: boolean; usageLimit: number | null; startsAt: string | null; endsAt: string | null; isActive: boolean;
};
const day = (d: string | null, end: boolean) => (d ? new Date(`${d}T${end ? "23:59:59" : "00:00:00"}+05:00`) : null); // Pakistan time

function values(i: PromoInput) {
  return { name: i.name, code: i.autoApply && !i.code ? null : i.code ? normalizeCode(i.code) : null, type: i.type, value: i.type === "FREE_SHIPPING" ? 0 : i.value, minOrderAmount: i.minOrderAmount, maxDiscount: i.type === "PERCENT" ? i.maxDiscount : null, freeShipping: i.type === "FREE_SHIPPING" ? true : i.freeShipping, autoApply: i.autoApply, usageLimit: i.usageLimit, startsAt: day(i.startsAt, false), endsAt: day(i.endsAt, true), isActive: i.isActive };
}
const audit = (actor: Actor, action: string, id: string, before: unknown, after: unknown) => db.insert(auditLogs).values({ actorUserId: actor.id, action, entity: "coupon", entityId: id, before: before as never, after: after as never, ip: actor.ip ?? null });

function mapDb(e: unknown): never {
  if (isUniqueViolation(e)) throw new ServiceError(409, "That code is already used by another offer", { code: "Already used" });
  throw e;
}

export async function createPromotion(i: PromoInput, actor: Actor) {
  try {
    const [r] = await db.insert(coupons).values(values(i)).returning();
    await audit(actor, "promotion.create", r.id, null, values(i));
    return toPromo(r);
  } catch (e) { return mapDb(e); }
}

export async function updatePromotion(id: string, i: PromoInput, actor: Actor) {
  const [before] = await db.select().from(coupons).where(eq(coupons.id, id));
  if (!before) throw new ServiceError(404, "Offer not found");
  try {
    const [r] = await db.update(coupons).set(values(i)).where(eq(coupons.id, id)).returning();
    await audit(actor, "promotion.update", id, toPromo(before), values(i));
    return toPromo(r);
  } catch (e) { return mapDb(e); }
}

// ───────────── Header banner ─────────────

export type BannerItem = { text: string; linkUrl: string; active: boolean };
export type BannerConfig = { enabled: boolean; items: BannerItem[] };
const BANNER_KEY = "banner.config";
/** Reads the saved banner. The first version stored a single text/link; it is shown as one message. */
export async function getBanner(): Promise<BannerConfig> {
  const raw = await getSetting<{ enabled?: boolean; items?: Partial<BannerItem>[]; text?: string; linkUrl?: string }>(BANNER_KEY, {});
  const items = Array.isArray(raw.items) ? raw.items : raw.text ? [{ text: raw.text, linkUrl: raw.linkUrl ?? "", active: true }] : [];
  return { enabled: Boolean(raw.enabled), items: items.map((i) => ({ text: i.text ?? "", linkUrl: i.linkUrl ?? "", active: i.active !== false })) };
}
/** Messages that are switched on and have text, in order. */
export const liveBannerItems = (b: BannerConfig) => (b.enabled ? b.items.filter((i) => i.active && i.text.trim()) : []);
export async function saveBanner(b: BannerConfig, actor: Actor) {
  const before = await getBanner();
  await setSetting(BANNER_KEY, b);
  await audit(actor, "promotion.banner", "banner", before, b);
}
