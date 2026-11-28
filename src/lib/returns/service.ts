import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { auditLogs, inventoryTransactions, orderItems, orderStatusHistory, orders, payments, productVariants, returnItems, returnRequests } from "@/db/schema";
import { ServiceError } from "@/lib/errors";
import { notify } from "@/lib/notifications/outbox";
import type { Actor } from "@/lib/catalog/admin";
import type { SessionUser } from "@/lib/auth/sessions";
import { checkReceiptName } from "@/lib/receipts";
import { getReturnsConfig } from "@/lib/store-config";
import { ACTIVE_RETURN, type ReturnReason, type ReturnStatus, reasonKeys } from "./options";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type Requester = { type: "customer"; user: SessionUser | null } | { type: "staff"; actor: Actor };

async function lockOrder(tx: Tx, orderId: string) {
  const [o] = await tx.select().from(orders).where(eq(orders.id, orderId)).for("update");
  if (!o) throw new ServiceError(404, "Order not found");
  return o;
}
const audit = (tx: Tx, actor: string | null, action: string, entityId: string, before: unknown, after: unknown, ip?: string | null) =>
  tx.insert(auditLogs).values({ actorUserId: actor, action, entity: "return", entityId, before: before as never, after: after as never, ip: ip ?? null });

/** Return steps appear in the order's status history too (the order status itself is unchanged by most of them). */
const trail = (tx: Tx, o: { id: string; status: (typeof orders.$inferSelect)["status"] }, by: string | null, number: number, text: string) =>
  tx.insert(orderStatusHistory).values({ orderId: o.id, fromStatus: o.status, toStatus: o.status, actorUserId: by, note: `Return RT-${number}: ${text}` });

/** When did the customer receive the order? (the DELIVERED entry in the order history) */
export async function deliveredAt(orderId: string): Promise<Date | null> {
  const [h] = await db.select({ at: orderStatusHistory.createdAt }).from(orderStatusHistory).where(and(eq(orderStatusHistory.orderId, orderId), eq(orderStatusHistory.toStatus, "DELIVERED"))).orderBy(desc(orderStatusHistory.createdAt)).limit(1);
  return h?.at ?? null;
}

/** Quantity of each order line already tied up in returns that are still alive. */
async function reservedQty(tx: Tx | typeof db, orderId: string) {
  const rows = await tx
    .select({ orderItemId: returnItems.orderItemId, q: sql<number>`sum(${returnItems.quantity})::int` })
    .from(returnItems).innerJoin(returnRequests, eq(returnRequests.id, returnItems.returnId))
    .where(and(eq(returnRequests.orderId, orderId), inArray(returnRequests.status, ACTIVE_RETURN)))
    .groupBy(returnItems.orderItemId);
  return new Map(rows.map((r) => [r.orderItemId, r.q]));
}

/** What a customer can still send back for an order, plus whether the return window is open. */
export async function returnOptions(orderId: string) {
  const [o] = await db.select().from(orders).where(eq(orders.id, orderId));
  if (!o) return null;
  const [items, reserved, at, cfg] = await Promise.all([db.select().from(orderItems).where(eq(orderItems.orderId, orderId)), reservedQty(db, orderId), deliveredAt(orderId), getReturnsConfig()]);
  const deadline = at ? new Date(at.getTime() + cfg.windowDays * 86_400_000) : null;
  const [prior] = await db.select({ n: returnRequests.number }).from(returnRequests).where(and(eq(returnRequests.orderId, orderId), sql`${returnRequests.status} <> 'CANCELLED'`)).limit(1);
  const used = Boolean(prior); // customers get one return per order (a cancelled request does not count)
  const open = o.status === "DELIVERED" && Boolean(deadline && deadline.getTime() >= Date.now()) && !used;
  return {
    open, used, deadline, windowDays: cfg.windowDays, delivered: o.status === "DELIVERED",
    items: items.map((i) => ({ id: i.id, name: i.productName, label: i.variantLabel, unitPrice: i.unitPrice, ordered: i.quantity, available: i.quantity - (reserved.get(i.id) ?? 0) })),
  };
}

export type RequestInput = { items: { orderItemId: string; quantity: number }[]; reason: string; details?: string | null };

export async function requestReturn(orderNumber: string, input: RequestInput, who: Requester, ownerCheck: (o: typeof orders.$inferSelect) => boolean) {
  if (!reasonKeys.includes(input.reason as ReturnReason)) throw new ServiceError(400, "Choose a reason", { reason: "Choose a reason" });
  const lines = input.items.filter((i) => i.quantity > 0);
  if (!lines.length) throw new ServiceError(400, "Choose at least one item to return");
  if (new Set(lines.map((l) => l.orderItemId)).size !== lines.length) throw new ServiceError(400, "Each item can appear once");
  const [found] = await db.select().from(orders).where(eq(orders.orderNumber, orderNumber));
  if (!found || !ownerCheck(found)) throw new ServiceError(404, "Order not found");

  const created = await db.transaction(async (tx) => {
    const o = await lockOrder(tx, found.id);
    if (o.status !== "DELIVERED") throw new ServiceError(409, "Returns can only be requested after the order is delivered");
    if (who.type === "customer") {
      const [prior] = await tx.select({ n: returnRequests.number }).from(returnRequests).where(and(eq(returnRequests.orderId, o.id), sql`${returnRequests.status} <> 'CANCELLED'`)).limit(1);
      if (prior) throw new ServiceError(409, "A return has already been requested for this order. Each order can be returned only once. Please contact the store if you need help.");
      const at = await deliveredAt(o.id);
      const cfg = await getReturnsConfig();
      if (!at || at.getTime() + cfg.windowDays * 86_400_000 < Date.now()) throw new ServiceError(409, `The ${cfg.windowDays}-day return window has closed. Please contact the store.`);
    }
    const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, o.id));
    const reserved = await reservedQty(tx, o.id);
    for (const l of lines) {
      const it = items.find((i) => i.id === l.orderItemId);
      if (!it) throw new ServiceError(400, "One of the items is not part of this order");
      if (!Number.isInteger(l.quantity) || l.quantity > it.quantity - (reserved.get(it.id) ?? 0)) throw new ServiceError(409, `${it.productName}: you can return at most ${it.quantity - (reserved.get(it.id) ?? 0)}`);
    }
    const byId = who.type === "staff" ? who.actor.id : who.user?.id ?? null;
    const [r] = await tx.insert(returnRequests).values({ orderId: o.id, initiatedBy: who.type === "staff" ? "STAFF" : "CUSTOMER", requestedById: byId, reason: input.reason, details: input.details?.trim() || null }).returning();
    await tx.insert(returnItems).values(lines.map((l) => ({ returnId: r.id, orderItemId: l.orderItemId, quantity: l.quantity })));
    await trail(tx, o, byId, r.number, `${who.type === "staff" ? "started by the store" : "requested by the customer"} (${lines.reduce((a, l) => a + l.quantity, 0)} item${lines.reduce((a, l) => a + l.quantity, 0) === 1 ? "" : "s"})`);
    await audit(tx, byId, "return.request", r.id, null, { order: orderNumber, reason: input.reason, items: lines }, who.type === "staff" ? who.actor.ip : null);
    return r;
  });
  if (who.type === "customer") await notify("owner.return_requested", found.id, { returnId: created.id });
  return created;
}

export async function customerCancelReturn(returnId: string, ownerCheck: (o: typeof orders.$inferSelect) => boolean, userId: string | null) {
  const [r0] = await db.select().from(returnRequests).where(eq(returnRequests.id, returnId));
  const [o0] = r0 ? await db.select().from(orders).where(eq(orders.id, r0.orderId)) : [];
  if (!r0 || !o0 || !ownerCheck(o0)) throw new ServiceError(404, "Return not found");
  await db.transaction(async (tx) => {
    const o = await lockOrder(tx, r0.orderId);
    const [r] = await tx.select().from(returnRequests).where(eq(returnRequests.id, returnId)).for("update");
    if (!["REQUESTED", "APPROVED"].includes(r.status)) throw new ServiceError(409, "This return can no longer be cancelled");
    await tx.update(returnRequests).set({ status: "CANCELLED", updatedAt: new Date() }).where(eq(returnRequests.id, returnId));
    await trail(tx, o, userId, r.number, "cancelled by the customer");
    await audit(tx, userId, "return.cancel", returnId, { status: r.status }, { status: "CANCELLED" });
  });
}

async function loadLocked(tx: Tx, returnId: string, allowed: ReturnStatus[], msg: string) {
  const [r0] = await tx.select({ orderId: returnRequests.orderId }).from(returnRequests).where(eq(returnRequests.id, returnId));
  if (!r0) throw new ServiceError(404, "Return not found");
  const order = await lockOrder(tx, r0.orderId);
  const [r] = await tx.select().from(returnRequests).where(eq(returnRequests.id, returnId)).for("update");
  if (!allowed.includes(r.status as ReturnStatus)) throw new ServiceError(409, msg);
  return { r, order };
}

export type ReturnAction =
  | { action: "approve"; note?: string | null }
  | { action: "reject"; note?: string | null }
  | { action: "receive"; restock: boolean; note?: string | null }
  | { action: "close"; note?: string | null }
  | { action: "refund"; amount: number; method: string; reference?: string | null; receipt?: string | null; note?: string | null };

/** Staff steps on a return request. Each runs on locked rows so two people cannot both receive or both refund it. */
export async function actOnReturn(returnId: string, a: ReturnAction, actor: Actor) {
  const now = new Date();
  const [rr] = await db.select({ orderId: returnRequests.orderId }).from(returnRequests).where(eq(returnRequests.id, returnId));
  await db.transaction(async (tx) => {
    if (a.action === "approve" || a.action === "reject") {
      const { r, order: o } = await loadLocked(tx, returnId, ["REQUESTED"], "This request has already been reviewed");
      if (a.action === "reject" && !a.note?.trim()) throw new ServiceError(400, "Tell the customer why the return is rejected", { note: "Required" });
      const status = a.action === "approve" ? "APPROVED" : "REJECTED";
      await tx.update(returnRequests).set({ status, staffNote: a.note?.trim() || null, decidedById: actor.id, decidedAt: now, updatedAt: now }).where(eq(returnRequests.id, r.id));
      await trail(tx, o, actor.id, r.number, `${a.action === "approve" ? "approved" : "rejected"}${a.note?.trim() ? ` (${a.note.trim()})` : ""}`);
      await audit(tx, actor.id, `return.${a.action}`, r.id, { status: r.status }, { status, note: a.note ?? null }, actor.ip);
      return;
    }

    if (a.action === "receive") {
      const { r, order } = await loadLocked(tx, returnId, ["APPROVED"], "Only an approved return can be marked as received");
      const lines = await tx.select({ item: orderItems, qty: returnItems.quantity }).from(returnItems).innerJoin(orderItems, eq(orderItems.id, returnItems.orderItemId)).where(eq(returnItems.returnId, r.id));
      if (a.restock) {
        const ids = lines.flatMap((l) => (l.item.variantId ? [l.item.variantId] : []));
        if (ids.length) await tx.select({ id: productVariants.id }).from(productVariants).where(inArray(productVariants.id, ids)).orderBy(productVariants.id).for("update");
        for (const l of lines) {
          if (!l.item.variantId) continue;
          const [v] = await tx.update(productVariants).set({ stock: sql`${productVariants.stock} + ${l.qty}` }).where(eq(productVariants.id, l.item.variantId)).returning({ stock: productVariants.stock });
          await tx.insert(inventoryTransactions).values({ variantId: l.item.variantId, delta: l.qty, stockAfter: v.stock, reason: "RETURN_RESTOCK", orderId: order.id, actorUserId: actor.id, note: `Return RT-${r.number}` });
        }
      }
      await tx.update(returnRequests).set({ status: "RECEIVED", restocked: a.restock, receivedById: actor.id, receivedAt: now, staffNote: a.note?.trim() || r.staffNote, updatedAt: now }).where(eq(returnRequests.id, r.id));
      await trail(tx, order, actor.id, r.number, `items received${a.restock ? " and put back in stock" : " (not restocked)"}`);
      // If every unit of the order has now come back, the order itself becomes RETURNED.
      const all = await tx.select({ id: orderItems.id, q: orderItems.quantity }).from(orderItems).where(eq(orderItems.orderId, order.id));
      const back = await tx.select({ id: returnItems.orderItemId, q: sql<number>`sum(${returnItems.quantity})::int` }).from(returnItems).innerJoin(returnRequests, eq(returnRequests.id, returnItems.returnId))
        .where(and(eq(returnRequests.orderId, order.id), inArray(returnRequests.status, ["RECEIVED", "REFUNDED", "CLOSED"]))).groupBy(returnItems.orderItemId);
      const done = all.every((i) => (back.find((b) => b.id === i.id)?.q ?? 0) >= i.q);
      if (done && order.status === "DELIVERED") {
        await tx.update(orders).set({ status: "RETURNED", updatedAt: now }).where(eq(orders.id, order.id));
        await tx.insert(orderStatusHistory).values({ orderId: order.id, fromStatus: "DELIVERED", toStatus: "RETURNED", actorUserId: actor.id, note: `All items returned (RT-${r.number})`, createdAt: sql`clock_timestamp()` as never });
      }
      await audit(tx, actor.id, "return.receive", r.id, { status: r.status }, { status: "RECEIVED", restock: a.restock }, actor.ip);
      return;
    }

    if (a.action === "close") {
      const { r, order: o } = await loadLocked(tx, returnId, ["RECEIVED"], "Only a received return can be closed");
      if (!a.note?.trim()) throw new ServiceError(400, "Explain why no refund is given", { note: "Required" });
      await tx.update(returnRequests).set({ status: "CLOSED", staffNote: a.note.trim(), updatedAt: now }).where(eq(returnRequests.id, r.id));
      await trail(tx, o, actor.id, r.number, `closed without refund (${a.note.trim()})`);
      await audit(tx, actor.id, "return.close", r.id, { status: r.status }, { status: "CLOSED", note: a.note }, actor.ip);
      return;
    }

    // refund
    const { r, order } = await loadLocked(tx, returnId, ["RECEIVED"], "A refund can only be recorded after the items are received");
    if (order.paymentStatus !== "PAID" && order.paymentStatus !== "REFUNDED") throw new ServiceError(409, "This order was never paid, so there is nothing to refund");
    if (!Number.isInteger(a.amount) || a.amount < 0) throw new ServiceError(400, "Enter the refund amount in whole rupees", { amount: "Invalid amount" });
    if (!a.method?.trim()) throw new ServiceError(400, "Say how the money was sent (e.g. bank transfer, JazzCash)", { method: "Required" });
    const receipt = await checkReceiptName(a.receipt);
    const [{ done }] = await tx.select({ done: sql<number>`coalesce(sum(${returnRequests.refundAmount}), 0)::int` }).from(returnRequests).where(and(eq(returnRequests.orderId, order.id), eq(returnRequests.status, "REFUNDED")));
    if (done + a.amount > order.total) throw new ServiceError(409, `You can refund at most Rs. ${order.total - done} more on this order`, { amount: "Too much" });
    await tx.update(returnRequests).set({ status: "REFUNDED", refundAmount: a.amount, refundMethod: a.method.trim().slice(0, 60), refundReference: a.reference?.trim().slice(0, 100) || null, refundReceiptFile: receipt, refundedById: actor.id, refundedAt: now, staffNote: a.note?.trim() || r.staffNote, updatedAt: now }).where(eq(returnRequests.id, r.id));
    await trail(tx, order, actor.id, r.number, `refund of Rs. ${a.amount} recorded (${a.method.trim().slice(0, 60)})`);
    if (done + a.amount >= order.total) { // everything the customer paid has been given back
      await tx.update(payments).set({ status: "REFUNDED" }).where(eq(payments.orderId, order.id));
      await tx.update(orders).set({ paymentStatus: "REFUNDED", ...(order.status === "RETURNED" ? { status: "REFUNDED" as const } : {}), updatedAt: now }).where(eq(orders.id, order.id));
      if (order.status === "RETURNED") await tx.insert(orderStatusHistory).values({ orderId: order.id, fromStatus: "RETURNED", toStatus: "REFUNDED", actorUserId: actor.id, note: `Refund recorded (RT-${r.number})`, createdAt: sql`clock_timestamp()` as never });
    }
    await audit(tx, actor.id, "return.refund", r.id, { status: r.status }, { status: "REFUNDED", amount: a.amount, method: a.method, reference: a.reference ?? null }, actor.ip);
  });
  const ev = ({ approve: "return.approved", reject: "return.rejected", receive: "return.received", refund: "return.refunded" } as const)[a.action as "approve"];
  if (ev && rr) await notify(ev, rr.orderId, { returnId, amount: a.action === "refund" ? a.amount : undefined, note: a.action === "reject" ? a.note : undefined });
}

// ───────────── Reading ─────────────

export async function returnsForOrder(orderId: string) {
  const rs = await db.select().from(returnRequests).where(eq(returnRequests.orderId, orderId)).orderBy(desc(returnRequests.createdAt));
  if (!rs.length) return [];
  const items = await db.select({ returnId: returnItems.returnId, qty: returnItems.quantity, name: orderItems.productName, label: orderItems.variantLabel, unitPrice: orderItems.unitPrice })
    .from(returnItems).innerJoin(orderItems, eq(orderItems.id, returnItems.orderItemId)).where(inArray(returnItems.returnId, rs.map((r) => r.id)));
  return rs.map((r) => {
    const its = items.filter((i) => i.returnId === r.id);
    return { ...r, items: its, itemsValue: its.reduce((a, i) => a + i.qty * i.unitPrice, 0) };
  });
}

export async function listReturnsAdmin(status?: string) {
  return db.select({ id: returnRequests.id, number: returnRequests.number, status: returnRequests.status, reason: returnRequests.reason, createdAt: returnRequests.createdAt, orderNumber: orders.orderNumber, customerName: orders.customerName, initiatedBy: returnRequests.initiatedBy })
    .from(returnRequests).innerJoin(orders, eq(orders.id, returnRequests.orderId))
    .where(status ? eq(returnRequests.status, status as ReturnStatus) : undefined).orderBy(desc(returnRequests.createdAt)).limit(200);
}
