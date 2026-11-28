import { createHash, randomBytes } from "crypto";
import { and, asc, eq, inArray, lt, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { cartItems, carts, productImages, productVariants, products } from "@/db/schema";
import { ServiceError } from "@/lib/errors";
import { visibleCategoryIds } from "@/lib/catalog/queries";
import { getStorefrontConfig } from "@/lib/storefront-config";
import { MAX_LINE_QTY, lineIssues, unitPriceFor } from "./pricing";

export const CART_COOKIE = "ls_cart";
export const CART_COOKIE_DAYS = 60;

const sha = (t: string) => createHash("sha256").update(t).digest("hex");
export const newGuestToken = () => randomBytes(32).toString("base64url");

export type CartOwner = { userId: string } | { guestToken: string };

export async function findCartId(owner: CartOwner): Promise<string | null> {
  const where = "userId" in owner ? eq(carts.userId, owner.userId) : eq(carts.guestToken, sha(owner.guestToken));
  const [c] = await db.select({ id: carts.id }).from(carts).where(where);
  return c?.id ?? null;
}

export async function getOrCreateCartId(owner: CartOwner): Promise<string> {
  const existing = await findCartId(owner);
  if (existing) return existing;
  const values = "userId" in owner ? { userId: owner.userId } : { guestToken: sha(owner.guestToken) };
  const [row] = await db.insert(carts).values(values).onConflictDoNothing().returning({ id: carts.id });
  return row?.id ?? (await findCartId(owner))!; // lost a race: someone else just created it
}

async function touch(cartId: string) {
  await db.update(carts).set({ updatedAt: new Date() }).where(eq(carts.id, cartId));
}

/** Adds to the quantity already in the cart. Checks the variant is buyable, the minimum order and stock. */
export async function addItem(cartId: string, variantId: string, quantity: number) {
  const [v] = await db
    .select({ stock: productVariants.stock, minOrderQty: productVariants.minOrderQty, active: productVariants.isActive, productId: productVariants.productId })
    .from(productVariants).where(eq(productVariants.id, variantId));
  if (!v || !v.active) throw new ServiceError(404, "This item is not available");
  const [p] = await db.select({ status: products.status, categoryId: products.categoryId }).from(products).where(eq(products.id, v.productId));
  if (!p || p.status !== "ACTIVE" || !(await visibleCategoryIds()).includes(p.categoryId)) throw new ServiceError(404, "This item is not available");
  if (v.stock <= 0) throw new ServiceError(409, "Out of stock");

  const [cur] = await db.select({ q: cartItems.quantity }).from(cartItems).where(and(eq(cartItems.cartId, cartId), eq(cartItems.variantId, variantId)));
  const next = (cur?.q ?? 0) + quantity;
  if (next < v.minOrderQty) throw new ServiceError(400, `Minimum order for this item is ${v.minOrderQty}`);
  if (next > v.stock) throw new ServiceError(409, `Only ${v.stock} available${cur ? ` (you already have ${cur.q} in your cart)` : ""}`);
  if (next > MAX_LINE_QTY) throw new ServiceError(400, `Maximum ${MAX_LINE_QTY} per item`);

  await db.insert(cartItems).values({ cartId, variantId, quantity }).onConflictDoUpdate({
    target: [cartItems.cartId, cartItems.variantId],
    set: { quantity: sql`${cartItems.quantity} + ${quantity}` },
  });
  await touch(cartId);
}

/** Sets an exact quantity. The cart may exceed stock only transiently; checkout re-checks everything. */
export async function setQuantity(cartId: string, variantId: string, quantity: number) {
  const [v] = await db.select({ stock: productVariants.stock, minOrderQty: productVariants.minOrderQty }).from(productVariants).where(eq(productVariants.id, variantId));
  const [line] = await db.select({ id: cartItems.id }).from(cartItems).where(and(eq(cartItems.cartId, cartId), eq(cartItems.variantId, variantId)));
  if (!line || !v) throw new ServiceError(404, "That item is not in your cart");
  if (quantity < v.minOrderQty) throw new ServiceError(400, `Minimum order for this item is ${v.minOrderQty}`);
  if (quantity > v.stock) throw new ServiceError(409, v.stock > 0 ? `Only ${v.stock} available` : "Out of stock");
  await db.update(cartItems).set({ quantity }).where(eq(cartItems.id, line.id));
  await touch(cartId);
}

export async function removeItem(cartId: string, variantId: string) {
  await db.delete(cartItems).where(and(eq(cartItems.cartId, cartId), eq(cartItems.variantId, variantId)));
  await touch(cartId);
}

/** Moves a guest cart into the user's cart, summing quantities and capping at stock. Deletes the guest cart. */
export async function mergeGuestCart(userId: string, guestToken: string) {
  const guestCartId = await findCartId({ guestToken });
  if (!guestCartId) return;
  const userCartId = await getOrCreateCartId({ userId });
  await db.transaction(async (tx) => {
    const guestItems = await tx.select().from(cartItems).where(eq(cartItems.cartId, guestCartId));
    for (const g of guestItems) {
      const [v] = await tx.select({ stock: productVariants.stock }).from(productVariants).where(eq(productVariants.id, g.variantId));
      const [mine] = await tx.select({ q: cartItems.quantity }).from(cartItems).where(and(eq(cartItems.cartId, userCartId), eq(cartItems.variantId, g.variantId)));
      const wanted = (mine?.q ?? 0) + g.quantity;
      const qty = Math.min(wanted, Math.max(v?.stock ?? 0, mine?.q ?? 0, 1), MAX_LINE_QTY);
      await tx.insert(cartItems).values({ cartId: userCartId, variantId: g.variantId, quantity: qty }).onConflictDoUpdate({
        target: [cartItems.cartId, cartItems.variantId], set: { quantity: qty },
      });
    }
    await tx.delete(carts).where(eq(carts.id, guestCartId));
    await tx.update(carts).set({ updatedAt: new Date() }).where(eq(carts.id, userCartId));
  });
}

export async function cartCount(owner: CartOwner | null): Promise<number> {
  if (!owner) return 0;
  const id = await findCartId(owner);
  if (!id) return 0;
  const [r] = await db.select({ n: sql<number>`coalesce(sum(${cartItems.quantity}), 0)::int` }).from(cartItems).where(eq(cartItems.cartId, id));
  return r.n;
}

export type PricedLine = {
  variantId: string; productId: string; productName: string; productSlug: string; variantLabel: string; sku: string; imageUrl: string | null;
  quantity: number; unitPrice: number; listPrice: number; lineTotal: number; taxRateBps: number | null;
  stock: number; minOrderQty: number; unavailable: boolean; issues: string[];
};
export type PricedCart = { lines: PricedLine[]; subtotal: number; itemCount: number; hasIssues: boolean };

/** Prices a cart from the database. Prices never come from the browser. */
export async function priceCart(cartId: string | null): Promise<PricedCart> {
  if (!cartId) return { lines: [], subtotal: 0, itemCount: 0, hasIssues: false };
  const rows = await db
    .select({
      variantId: productVariants.id, quantity: cartItems.quantity, createdAt: cartItems.createdAt,
      sku: productVariants.sku, label: productVariants.label, price: productVariants.price, salePrice: productVariants.salePrice,
      stock: productVariants.stock, minOrderQty: productVariants.minOrderQty, variantActive: productVariants.isActive, taxRateBps: productVariants.taxRateBps,
      productId: products.id, productName: products.name, productSlug: products.slug, productStatus: products.status, categoryId: products.categoryId,
    })
    .from(cartItems)
    .innerJoin(productVariants, eq(productVariants.id, cartItems.variantId))
    .innerJoin(products, eq(products.id, productVariants.productId))
    .where(eq(cartItems.cartId, cartId))
    .orderBy(asc(cartItems.createdAt));
  if (!rows.length) return { lines: [], subtotal: 0, itemCount: 0, hasIssues: false };

  const [tiers, images, visible, cfg] = await Promise.all([
    db.execute<{ variant_id: string; min_qty: number; price: number }>(sql`select variant_id, min_qty, price from price_tiers where variant_id in (${sql.join(rows.map((r) => sql`${r.variantId}`), sql`, `)})`).then((r) => r.rows),
    db.select().from(productImages).where(inArray(productImages.productId, [...new Set(rows.map((r) => r.productId))])).orderBy(asc(productImages.sortOrder)),
    visibleCategoryIds(),
    getStorefrontConfig(),
  ]);
  const firstImage = new Map<string, string>();
  for (const i of images) if (!firstImage.has(i.productId)) firstImage.set(i.productId, i.url);

  const lines: PricedLine[] = rows.map((r) => {
    const t = tiers.filter((x) => x.variant_id === r.variantId).map((x) => ({ minQty: x.min_qty, price: x.price }));
    const unitPrice = unitPriceFor({ price: r.price, salePrice: r.salePrice, tiers: t }, r.quantity, cfg.features.bulkPricing);
    const { unavailable, issues } = lineIssues(
      { productActive: r.productStatus === "ACTIVE", categoryVisible: visible.includes(r.categoryId), variantActive: r.variantActive, stock: r.stock, minOrderQty: r.minOrderQty },
      r.quantity,
    );
    return {
      variantId: r.variantId, productId: r.productId, productName: r.productName, productSlug: r.productSlug, variantLabel: r.label, sku: r.sku,
      imageUrl: firstImage.get(r.productId) ?? null, quantity: r.quantity, unitPrice, listPrice: r.price, lineTotal: unitPrice * r.quantity,
      taxRateBps: r.taxRateBps, stock: r.stock, minOrderQty: r.minOrderQty, unavailable, issues,
    };
  });
  const buyable = lines.filter((l) => !l.unavailable);
  return {
    lines,
    subtotal: buyable.reduce((a, l) => a + l.lineTotal, 0),
    itemCount: buyable.reduce((a, l) => a + l.quantity, 0),
    hasIssues: lines.some((l) => l.unavailable || l.issues.length > 0),
  };
}

/** Housekeeping: delete guest carts untouched for a long time (run from a scheduled job later). */
export async function purgeStaleGuestCarts(days = CART_COOKIE_DAYS) {
  const cutoff = new Date(Date.now() - days * 86_400_000);
  const rows = await db.delete(carts).where(and(sql`${carts.userId} is null`, lt(carts.updatedAt, cutoff))).returning({ id: carts.id });
  return rows.length;
}
