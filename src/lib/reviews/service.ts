import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { auditLogs, orderItems, orders, productReviews, productVariants, products, users } from "@/db/schema";
import { ServiceError } from "@/lib/errors";
import type { Actor } from "@/lib/catalog/admin";

/** "Ali Khan" -> "Ali K." so a review never shows a full name. */
export const displayName = (name: string) => {
  const [first = "Customer", ...rest] = name.trim().split(/\s+/);
  const last = rest.length ? rest[rest.length - 1] : "";
  return last ? `${first} ${last[0].toUpperCase()}.` : first;
};

/** Average and count of the reviews customers can see. */
export async function ratingSummaries(productIds: string[]) {
  const map = new Map<string, { avg: number; count: number }>();
  if (!productIds.length) return map;
  const rows = await db.select({ id: productReviews.productId, avg: sql<number>`round(avg(${productReviews.rating})::numeric, 1)::float`, n: sql<number>`count(*)::int` })
    .from(productReviews).where(and(inArray(productReviews.productId, productIds), eq(productReviews.isHidden, false))).groupBy(productReviews.productId);
  for (const r of rows) map.set(r.id, { avg: r.avg, count: r.n });
  return map;
}

export async function visibleReviews(productId: string, limit = 30) {
  const rows = await db.select({ id: productReviews.id, rating: productReviews.rating, title: productReviews.title, body: productReviews.body, createdAt: productReviews.createdAt, name: users.name })
    .from(productReviews).innerJoin(users, eq(users.id, productReviews.userId))
    .where(and(eq(productReviews.productId, productId), eq(productReviews.isHidden, false))).orderBy(desc(productReviews.createdAt)).limit(limit);
  return rows.map((r) => ({ ...r, name: displayName(r.name) }));
}

/** Only customers whose order containing this product was delivered may review it (verified buyers). */
export async function hasBought(userId: string, productId: string) {
  const [r] = await db.select({ id: orders.id }).from(orders)
    .innerJoin(orderItems, eq(orderItems.orderId, orders.id)).innerJoin(productVariants, eq(productVariants.id, orderItems.variantId))
    .where(and(eq(orders.userId, userId), eq(orders.status, "DELIVERED"), eq(productVariants.productId, productId))).limit(1);
  return Boolean(r);
}

export const myReview = async (userId: string, productId: string) =>
  (await db.select().from(productReviews).where(and(eq(productReviews.userId, userId), eq(productReviews.productId, productId))))[0] ?? null;

/** Creates the customer's review, or replaces their earlier one (one review per product). A hidden review stays hidden when edited. */
export async function submitReview(user: { id: string; role: string }, input: { productId: string; rating: number; title: string; body: string }) {
  if (user.role !== "CUSTOMER") throw new ServiceError(403, "Only customers can write reviews");
  const [p] = await db.select({ id: products.id }).from(products).where(and(eq(products.id, input.productId), eq(products.status, "ACTIVE")));
  if (!p) throw new ServiceError(404, "Product not found");
  if (!(await hasBought(user.id, input.productId))) throw new ServiceError(403, "You can review a product after your order containing it has been delivered");
  const [r] = await db.insert(productReviews).values({ productId: input.productId, userId: user.id, rating: input.rating, title: input.title || null, body: input.body })
    .onConflictDoUpdate({ target: [productReviews.userId, productReviews.productId], set: { rating: input.rating, title: input.title || null, body: input.body, updatedAt: new Date() } }).returning();
  return r;
}

export async function listReviewsAdmin(filter: "all" | "visible" | "hidden" = "all") {
  const where = filter === "all" ? undefined : eq(productReviews.isHidden, filter === "hidden");
  return db.select({ id: productReviews.id, rating: productReviews.rating, title: productReviews.title, body: productReviews.body, isHidden: productReviews.isHidden, hiddenReason: productReviews.hiddenReason, hiddenAt: productReviews.hiddenAt, createdAt: productReviews.createdAt, productName: products.name, productSlug: products.slug, customer: users.name, customerContact: sql<string>`coalesce(${users.email}, ${users.mobile}, '')` })
    .from(productReviews).innerJoin(products, eq(products.id, productReviews.productId)).innerJoin(users, eq(users.id, productReviews.userId))
    .where(where).orderBy(desc(productReviews.createdAt)).limit(200);
}

export async function setReviewHidden(id: string, hidden: boolean, reason: string | null | undefined, actor: Actor) {
  const now = new Date();
  await db.transaction(async (tx) => {
    const [before] = await tx.select().from(productReviews).where(eq(productReviews.id, id)).for("update");
    if (!before) throw new ServiceError(404, "Review not found");
    await tx.update(productReviews).set({ isHidden: hidden, hiddenById: hidden ? actor.id : null, hiddenAt: hidden ? now : null, hiddenReason: hidden ? reason?.trim() || null : null, updatedAt: now }).where(eq(productReviews.id, id));
    await tx.insert(auditLogs).values({ actorUserId: actor.id, action: hidden ? "review.hide" : "review.unhide", entity: "review", entityId: id, before: { isHidden: before.isHidden }, after: { isHidden: hidden, reason: reason ?? null }, ip: actor.ip ?? null });
  });
}
