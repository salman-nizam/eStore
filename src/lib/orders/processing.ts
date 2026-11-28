import { checkReceiptName } from "@/lib/receipts";
import { releaseUse } from "@/lib/promotions/service";
import { eq, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { auditLogs, inventoryTransactions, orderItems, orderStatusHistory, orders, payments, productVariants, shipments } from "@/db/schema";
import { ServiceError } from "@/lib/errors";
import { notify } from "@/lib/notifications/outbox";
import type { Actor } from "@/lib/catalog/admin";
import { NEXT, nextFor, type OrderStatus } from "./transitions";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function lockOrder(tx: Tx, orderNumber: string) {
  const [o] = await tx.select().from(orders).where(eq(orders.orderNumber, orderNumber)).for("update");
  if (!o) throw new ServiceError(404, "Order not found");
  return o;
}

async function putStockBack(tx: Tx, orderId: string, reason: "ORDER_CANCELLED" | "RETURN_RESTOCK", actorId: string) {
  const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, orderId));
  const ids = items.flatMap((i) => (i.variantId ? [i.variantId] : []));
  if (ids.length) await tx.select({ id: productVariants.id }).from(productVariants).where(inArray(productVariants.id, ids)).orderBy(productVariants.id).for("update");
  for (const i of items) {
    if (!i.variantId) continue;
    const [v] = await tx.update(productVariants).set({ stock: sql`${productVariants.stock} + ${i.quantity}` }).where(eq(productVariants.id, i.variantId)).returning({ stock: productVariants.stock });
    await tx.insert(inventoryTransactions).values({ variantId: i.variantId, delta: i.quantity, stockAfter: v.stock, reason, orderId, actorUserId: actorId });
  }
}

export type TransitionInput = { to: OrderStatus; note?: string | null; courier?: string | null; trackingNumber?: string | null; restock?: boolean };

/**
 * Moves an order to its next status. Everything happens in one transaction on a locked order row, so two
 * people clicking at once cannot both win. Cancelling returns stock; a return returns stock only if asked.
 */
export async function transitionOrder(orderNumber: string, input: TransitionInput, actor: Actor) {
  const { to } = input;
  const orderId = await db.transaction(async (tx) => {
    const o = await lockOrder(tx, orderNumber);
    if (!NEXT[o.status as OrderStatus].includes(to) || !nextFor({ status: o.status as OrderStatus, paymentStatus: o.paymentStatus }).includes(to)) {
      throw new ServiceError(409, `An order that is ${o.status.toLowerCase().replace(/_/g, " ")} cannot be moved to ${to.toLowerCase().replace(/_/g, " ")}`);
    }
    const now = new Date();
    const set: Partial<typeof orders.$inferInsert> = { status: to, updatedAt: now };

    // Bank transfers must be verified before the shop spends effort on the order.
    if (o.paymentMethod === "BANK_TRANSFER" && o.paymentStatus !== "PAID" && ["PROCESSING", "PACKED", "SHIPPED"].includes(to)) {
      throw new ServiceError(409, "Verify the bank payment before processing or shipping this order");
    }
    if (to === "CONFIRMED") set.confirmedAt = now;
    if (to === "SHIPPED") {
      const courier = input.courier?.trim(), tracking = input.trackingNumber?.trim();
      if (!courier || !tracking) throw new ServiceError(400, "Enter the courier and the tracking number", { courier: courier ? "" : "Required", trackingNumber: tracking ? "" : "Required" });
      await tx.insert(shipments).values({ orderId: o.id, courier: courier.slice(0, 80), trackingNumber: tracking.slice(0, 80), dispatchedAt: now });
    }
    if (to === "DELIVERED") {
      await tx.update(shipments).set({ deliveredAt: now }).where(eq(shipments.orderId, o.id));
      if (o.paymentMethod === "COD" && o.paymentStatus !== "PAID") { // the courier collected the cash
        await tx.update(payments).set({ status: "PAID", verifiedById: actor.id, verifiedAt: now }).where(eq(payments.orderId, o.id));
        set.paymentStatus = "PAID";
      }
    }
    if (to === "CANCELLED") {
      await putStockBack(tx, o.id, "ORDER_CANCELLED", actor.id);
      await releaseUse(tx, o.couponId);
      if (o.paymentStatus !== "PAID") { await tx.update(payments).set({ status: "FAILED" }).where(eq(payments.orderId, o.id)); set.paymentStatus = "FAILED"; }
    }
    if (to === "RETURNED") {
      if (input.restock) await putStockBack(tx, o.id, "RETURN_RESTOCK", actor.id);
      if (o.paymentStatus !== "PAID") { await tx.update(payments).set({ status: "FAILED" }).where(eq(payments.orderId, o.id)); set.paymentStatus = "FAILED"; }
    }
    if (to === "REFUNDED") {
      await tx.update(payments).set({ status: "REFUNDED" }).where(eq(payments.orderId, o.id));
      set.paymentStatus = "REFUNDED";
    }
    await tx.update(orders).set(set).where(eq(orders.id, o.id));
    const note = [input.note?.trim(), to === "RETURNED" ? (input.restock ? "Stock returned to inventory" : "Stock not returned") : null].filter(Boolean).join(" · ") || null;
    await tx.insert(orderStatusHistory).values({ orderId: o.id, fromStatus: o.status, toStatus: to, actorUserId: actor.id, note });
    await tx.insert(auditLogs).values({ actorUserId: actor.id, action: "order.status", entity: "order", entityId: o.id, before: { status: o.status }, after: { status: to }, ip: actor.ip ?? null });
    return o.id;
  });
  const ev = ({ CONFIRMED: "order.confirmed", SHIPPED: "order.shipped", DELIVERED: "order.delivered", CANCELLED: "order.cancelled" } as const)[to as "CONFIRMED"];
  if (ev) await notify(ev, orderId, { courier: input.courier?.trim(), tracking: input.trackingNumber?.trim() });
}

/** Staff decision on a bank transfer: payment received (needs the bank reference) or rejected. */
export async function reviewBankPayment(orderNumber: string, input: { approve: boolean; bankReference?: string | null; note?: string | null; receipt?: string | null }, actor: Actor) {
  const receipt = await checkReceiptName(input.receipt);
  const orderId = await db.transaction(async (tx) => {
    const o = await lockOrder(tx, orderNumber);
    if (o.paymentMethod !== "BANK_TRANSFER") throw new ServiceError(400, "Only bank transfer payments are verified by hand");
    if (o.paymentStatus !== "PENDING") throw new ServiceError(409, "This payment has already been reviewed");
    if (o.status === "CANCELLED") throw new ServiceError(409, "This order is cancelled");
    const ref = input.bankReference?.trim();
    if (input.approve && !ref) throw new ServiceError(400, "Enter the bank reference or transaction ID", { bankReference: "Required" });
    const now = new Date();
    if (input.approve) {
      await tx.update(payments).set({ status: "PAID", bankReference: ref!.slice(0, 100), receiptFile: receipt, verifiedById: actor.id, verifiedAt: now }).where(eq(payments.orderId, o.id));
      await tx.update(orders).set({ paymentStatus: "PAID", updatedAt: now }).where(eq(orders.id, o.id));
    } else {
      await tx.update(payments).set({ status: "FAILED", receiptFile: receipt, verifiedById: actor.id, verifiedAt: now }).where(eq(payments.orderId, o.id));
      await tx.update(orders).set({ paymentStatus: "FAILED", updatedAt: now }).where(eq(orders.id, o.id));
    }
    const text = input.approve ? `Bank payment verified (ref ${ref})` : "Bank payment rejected";
    await tx.insert(orderStatusHistory).values({ orderId: o.id, fromStatus: o.status, toStatus: o.status, actorUserId: actor.id, note: [text, input.note?.trim()].filter(Boolean).join(" · ") });
    await tx.insert(auditLogs).values({ actorUserId: actor.id, action: input.approve ? "payment.verify" : "payment.reject", entity: "order", entityId: o.id, before: { paymentStatus: o.paymentStatus }, after: { paymentStatus: input.approve ? "PAID" : "FAILED", bankReference: ref ?? null }, ip: actor.ip ?? null });
    return o.id;
  });
  await notify(input.approve ? "payment.verified" : "payment.rejected", orderId);
}
