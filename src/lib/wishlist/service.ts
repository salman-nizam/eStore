import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { products, wishlistItems } from "@/db/schema";
import { ServiceError } from "@/lib/errors";
import { listProducts, visibleCategoryIds } from "@/lib/catalog/queries";

export async function addToWishlist(userId: string, productId: string) {
  const [p] = await db.select({ status: products.status, categoryId: products.categoryId }).from(products).where(eq(products.id, productId));
  if (!p || p.status !== "ACTIVE" || !(await visibleCategoryIds()).includes(p.categoryId)) throw new ServiceError(404, "Product not found");
  await db.insert(wishlistItems).values({ userId, productId }).onConflictDoNothing(); // idempotent
}

export async function removeFromWishlist(userId: string, productId: string) {
  await db.delete(wishlistItems).where(and(eq(wishlistItems.userId, userId), eq(wishlistItems.productId, productId)));
}

export async function wishlistProductIds(userId: string): Promise<string[]> {
  return (await db.select({ id: wishlistItems.productId }).from(wishlistItems).where(eq(wishlistItems.userId, userId))).map((r) => r.id);
}

/** Wishlisted products that are still visible to customers. */
export async function getWishlist(userId: string) {
  const ids = await wishlistProductIds(userId);
  if (!ids.length) return [];
  return (await listProducts({ productIds: ids, pageSize: 60 })).items;
}
