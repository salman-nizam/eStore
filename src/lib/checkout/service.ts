import { timingSafeEqual } from "crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { cartItems, inventoryTransactions, orderItems, orderStatusHistory, orders, payments, productVariants, shipments } from "@/db/schema";
import { ServiceError, isUniqueViolation } from "@/lib/errors";
import { normalizeEmail, normalizeMobile } from "@/lib/auth/identifiers";
import type { SessionUser } from "@/lib/auth/sessions";
import { createAddress } from "@/lib/account/service";
import { priceCart } from "@/lib/cart/service";
import { notify } from "@/lib/notifications/outbox";
import { getStorefrontConfig } from "@/lib/storefront-config";
import { getPaymentOptions, getShippingConfig } from "@/lib/store-config";
import type { CheckoutInput } from "./schemas";
import { embeddedTax, shippingFor, totalsFor } from "./quote";
import { claimUse, releaseUse, resolvePromotion } from "@/lib/promotions/service";

export type PlacedOrder = { id: string; orderNumber: string; total: number; created: boolean };

const findByKey = async (key: string) => (await db.select().from(orders).where(eq(orders.idempotencyKey, key)))[0] ?? null;

/**
 * Turns the cart into an order. Everything that matters is decided here, on the server, inside one
 * transaction: variant rows are locked, the cart is re-priced from the database, stock is taken with a
 * guarded UPDATE (it can never go below zero) and every change is written to the stock ledger.
 * Sending the same idempotency key again returns the first order instead of creating another.
 */
export async function placeOrder(input: CheckoutInput, who: { user: SessionUser | null; cartId: string | null }): Promise<PlacedOrder> {
  if (who.user && who.user.role !== "CUSTOMER") throw new ServiceError(403, "Owner and staff accounts cannot place orders");
  const again = await findByKey(input.idempotencyKey);
  if (again) {
    if (again.userId && again.userId !== who.user?.id) throw new ServiceError(409, "This request was already used");
    return { id: again.id, orderNumber: again.orderNumber, total: again.total, created: false };
  }
  if (!who.user && !(await getStorefrontConfig()).features.guestCheckout) throw new ServiceError(401, "Please sign in to place an order");
  const options = await getPaymentOptions();
  if (!options.includes(input.paymentMethod)) throw new ServiceError(400, "That payment method is not available", { paymentMethod: "Not available" });
  if (!who.cartId) throw new ServiceError(400, "Your cart is empty");
  const cartId = who.cartId;
  const shippingCfg = await getShippingConfig();
  const mobile = normalizeMobile(input.mobile)!;
  const email = input.email ? normalizeEmail(input.email) : null;

  try {
    const placed = await db.transaction(async (tx) => {
      const lines = await tx.select({ variantId: cartItems.variantId }).from(cartItems).where(eq(cartItems.cartId, cartId));
      if (!lines.length) {
        const raced = await tx.select().from(orders).where(eq(orders.idempotencyKey, input.idempotencyKey));
        if (raced[0]) return { id: raced[0].id, orderNumber: raced[0].orderNumber, total: raced[0].total, created: false };
        throw new ServiceError(400, "Your cart is empty");
      }
      // Lock in a fixed order so two checkouts cannot deadlock.
      await tx.select({ id: productVariants.id }).from(productVariants).where(inArray(productVariants.id, lines.map((l) => l.variantId))).orderBy(productVariants.id).for("update");
      const raced = await tx.select().from(orders).where(eq(orders.idempotencyKey, input.idempotencyKey));
      if (raced[0]) return { id: raced[0].id, orderNumber: raced[0].orderNumber, total: raced[0].total, created: false };

      const cart = await priceCart(cartId); // read after the locks, so it sees the latest committed stock
      if (cart.hasIssues) {
        const bad = cart.lines.filter((l) => l.unavailable || l.issues.length).map((l) => `${l.productName}: ${l.unavailable ? "no longer available" : l.issues[0]}`);
        throw new ServiceError(409, `Please review your cart. ${bad.join("; ")}`);
      }
      const promo = await resolvePromotion(cart.subtotal, shippingFor(cart.subtotal, shippingCfg, input.province), input.couponCode);
      if (input.couponCode && !promo.promo) throw new ServiceError(400, promo.message ?? "This code is not valid", { couponCode: promo.message ?? "Not valid" });
      if (promo.promo) await claimUse(tx, promo.promo.id);
      const totals = totalsFor(cart.subtotal, shippingCfg, promo.discount, input.province, promo.freeShipping);

      for (const l of cart.lines) {
        const [row] = await tx.update(productVariants).set({ stock: sql`${productVariants.stock} - ${l.quantity}` })
          .where(and(eq(productVariants.id, l.variantId), sql`${productVariants.stock} >= ${l.quantity}`)).returning({ stock: productVariants.stock });
        if (!row) throw new ServiceError(409, `${l.productName}: not enough stock left`);
      }
      const [order] = await tx.insert(orders).values({
        userId: who.user?.id ?? null, customerName: input.name, customerMobile: mobile, customerEmail: email,
        shipProvince: input.province, shipCity: input.city, shipArea: input.area, shipAddress: input.line1,
        shipPostalCode: input.postalCode || null, deliveryNotes: input.deliveryNotes || null,
        subtotal: totals.subtotal, discountTotal: totals.discount, couponId: promo.promo?.id ?? null, shippingTotal: totals.shipping, taxTotal: totals.tax, total: totals.total,
        paymentMethod: input.paymentMethod, idempotencyKey: input.idempotencyKey, whatsappOptIn: input.whatsappOptIn,
      }).returning();
      await tx.insert(orderItems).values(cart.lines.map((l) => ({
        orderId: order.id, variantId: l.variantId, productName: l.productName, variantLabel: l.variantLabel, sku: l.sku,
        unitPrice: l.unitPrice, quantity: l.quantity, taxAmount: embeddedTax(l.lineTotal, l.taxRateBps), lineTotal: l.lineTotal,
      })));
      for (const l of cart.lines) {
        const [v] = await tx.select({ stock: productVariants.stock }).from(productVariants).where(eq(productVariants.id, l.variantId));
        await tx.insert(inventoryTransactions).values({ variantId: l.variantId, delta: -l.quantity, stockAfter: v.stock, reason: "ORDER_PLACED", orderId: order.id, actorUserId: who.user?.id ?? null });
      }
      await tx.insert(payments).values({ orderId: order.id, method: input.paymentMethod, amount: totals.total, status: "PENDING" });
      await tx.insert(orderStatusHistory).values({ orderId: order.id, fromStatus: null, toStatus: "PENDING", actorUserId: who.user?.id ?? null, note: "Order placed" });
      await tx.delete(cartItems).where(eq(cartItems.cartId, cartId));
      return { id: order.id, orderNumber: order.orderNumber, total: order.total, created: true };
    });
    if (placed.created && who.user && input.saveAddress) {
      await createAddress(who.user.id, { recipientName: input.name, mobile, province: input.province, city: input.city, area: input.area, line1: input.line1, postalCode: input.postalCode || null, isDefault: false }).catch(() => undefined);
    }
    if (placed.created) { await notify("order.placed", placed.id); await notify("owner.new_order", placed.id); }
    return placed;
  } catch (e) {
    if (isUniqueViolation(e)) { // same key arrived twice at the same instant
      const o = await findByKey(input.idempotencyKey);
      if (o) return { id: o.id, orderNumber: o.orderNumber, total: o.total, created: false };
    }
    throw e;
  }
}

// ───────────── Reading orders ─────────────

export type Viewer = { user: SessionUser | null; key?: string | null };

function keyMatches(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Order with items, payment and history. Customers see their own orders; guests need the secret key from their confirmation link. */
export function ownsOrder(o: { userId: string | null; idempotencyKey: string }, viewer: Viewer): boolean {
  return Boolean((viewer.user && o.userId === viewer.user.id) || (viewer.key && keyMatches(viewer.key, o.idempotencyKey)));
}

export async function getOrderFor(orderNumber: string, viewer: Viewer | "admin") {
  const [o] = await db.select().from(orders).where(eq(orders.orderNumber, orderNumber));
  if (!o) return null;
  if (viewer !== "admin") {
    const mine = viewer.user && o.userId === viewer.user.id;
    const keyed = viewer.key && keyMatches(viewer.key, o.idempotencyKey);
    if (!mine && !keyed) return null;
  }
  const [items, pay, history, ships] = await Promise.all([
    db.select().from(orderItems).where(eq(orderItems.orderId, o.id)),
    db.select().from(payments).where(eq(payments.orderId, o.id)),
    db.select().from(orderStatusHistory).where(eq(orderStatusHistory.orderId, o.id)).orderBy(orderStatusHistory.createdAt),
    db.select().from(shipments).where(eq(shipments.orderId, o.id)).orderBy(shipments.createdAt),
  ]);
  return { order: o, items, payments: pay, history, shipments: ships };
}

export async function listOrdersForUser(userId: string) {
  return db.select({ orderNumber: orders.orderNumber, total: orders.total, status: orders.status, paymentMethod: orders.paymentMethod, paymentStatus: orders.paymentStatus, createdAt: orders.createdAt })
    .from(orders).where(eq(orders.userId, userId)).orderBy(desc(orders.createdAt)).limit(100);
}

export async function listOrdersAdmin(status?: string) {
  const where = status ? eq(orders.status, status as never) : undefined;
  return db.select({ orderNumber: orders.orderNumber, customerName: orders.customerName, customerMobile: orders.customerMobile, total: orders.total, status: orders.status, paymentMethod: orders.paymentMethod, paymentStatus: orders.paymentStatus, createdAt: orders.createdAt })
    .from(orders).where(where).orderBy(desc(orders.createdAt)).limit(200);
}

// ───────────── Cancelling ─────────────

/** Cancels a PENDING, unpaid order: stock goes back and the ledger and history record it. Used by the customer button and by a WhatsApp "cancel" reply. */
export async function cancelPending(orderId: string, actorUserId: string | null, note: string) {
  await db.transaction(async (tx) => {
    const [o] = await tx.select().from(orders).where(eq(orders.id, orderId)).for("update");
    if (o.status !== "PENDING") throw new ServiceError(409, "This order can no longer be cancelled online. Please contact the store.");
    if (o.paymentStatus === "PAID") throw new ServiceError(409, "This order has been paid. Please contact the store to cancel it.");
    const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, o.id));
    const ids = items.flatMap((i) => (i.variantId ? [i.variantId] : []));
    if (ids.length) await tx.select({ id: productVariants.id }).from(productVariants).where(inArray(productVariants.id, ids)).orderBy(productVariants.id).for("update");
    for (const i of items) {
      if (!i.variantId) continue;
      const [v] = await tx.update(productVariants).set({ stock: sql`${productVariants.stock} + ${i.quantity}` }).where(eq(productVariants.id, i.variantId)).returning({ stock: productVariants.stock });
      await tx.insert(inventoryTransactions).values({ variantId: i.variantId, delta: i.quantity, stockAfter: v.stock, reason: "ORDER_CANCELLED", orderId: o.id, actorUserId });
    }
    await releaseUse(tx, o.couponId);
    await tx.update(orders).set({ status: "CANCELLED", updatedAt: new Date() }).where(eq(orders.id, o.id));
    await tx.update(payments).set({ status: "FAILED" }).where(eq(payments.orderId, o.id));
    await tx.insert(orderStatusHistory).values({ orderId: o.id, fromStatus: "PENDING", toStatus: "CANCELLED", actorUserId, note });
  });
  await notify("order.cancelled", orderId);
}

/** A customer may cancel while the order is still PENDING and unpaid. */
export async function cancelOrder(orderNumber: string, viewer: Viewer) {
  const found = await getOrderFor(orderNumber, viewer);
  if (!found) throw new ServiceError(404, "Order not found");
  await cancelPending(found.order.id, viewer.user?.id ?? null, "Cancelled by customer");
}
