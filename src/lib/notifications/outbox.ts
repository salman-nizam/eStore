import { log } from "@/lib/log";
import { captureError, ctxOf } from "@/lib/error-log";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { notifications, orders, returnRequests } from "@/db/schema";
import { appUrl } from "@/lib/email/send";
import { formatPKR } from "@/lib/format";
import { getStoreName } from "@/lib/store-config";
import { getNotifyConfig } from "./config";
import { EVENTS, toWhatsAppNumber, type EventKey } from "./events";
import { renderEmail, type Payload } from "./messages";
import { NotConfigured, sendConfiguredEmail, sendWhatsAppTemplate } from "./senders";
import { returnCode } from "@/lib/returns/options";

const MAX_ATTEMPTS = 5;
const BACKOFF_MIN = [1, 5, 15, 60, 240];

type Extra = { courier?: string; tracking?: string; returnId?: string; amount?: number; note?: string | null };

/**
 * Records which messages an event should produce (one row per channel and person) in the outbox.
 * It never throws: a notification problem must not undo an order change.
 */
export async function notify(event: EventKey, orderId: string, extra: Extra = {}): Promise<number> {
  try {
    const [cfg, store] = await Promise.all([getNotifyConfig(), getStoreName()]);
    const toggle = cfg.events[event];
    const [o] = await db.select().from(orders).where(eq(orders.id, orderId));
    if (!o) return 0;
    log.info("order_event", { event, order: o.orderNumber });
    const def = EVENTS[event];
    let rc: string | undefined;
    if (extra.returnId) { const [r] = await db.select({ n: returnRequests.number }).from(returnRequests).where(eq(returnRequests.id, extra.returnId)); if (r) rc = returnCode(r.n); }
    const payload: Payload = {
      storeName: store, name: o.customerName, customerName: o.customerName, orderNumber: o.orderNumber, total: formatPKR(o.total),
      orderUrl: `${appUrl()}/order/${o.orderNumber}?k=${o.idempotencyKey}`, courier: extra.courier, tracking: extra.tracking, returnCode: rc,
      amount: extra.amount !== undefined ? formatPKR(extra.amount) : undefined, note: extra.note ?? undefined,
    };
    const rows: (typeof notifications.$inferInsert)[] = [];
    const add = (channel: "EMAIL" | "WHATSAPP", recipient: string) => rows.push({ channel, recipient, template: event, payload: payload as never, orderId: o.id });
    if (def.audience === "customer") {
      if (toggle.email && cfg.email.enabled && o.customerEmail) add("EMAIL", o.customerEmail);
      if (toggle.whatsapp && cfg.whatsapp.enabled && o.whatsappOptIn && cfg.whatsapp.templates[event]?.name) add("WHATSAPP", toWhatsAppNumber(o.customerMobile));
    } else {
      payload.orderUrl = `${appUrl()}/admin/orders/${o.orderNumber}`; // owners get the admin link, not the customer's private link
      if (toggle.email && cfg.email.enabled && cfg.owner.alertEmail) add("EMAIL", cfg.owner.alertEmail);
      if (toggle.whatsapp && cfg.whatsapp.enabled && cfg.owner.alertWhatsapp && cfg.whatsapp.templates[event]?.name) add("WHATSAPP", toWhatsAppNumber(cfg.owner.alertWhatsapp.replace(/[\s-]/g, "").replace(/^\+?92/, "0")));
    }
    if (!rows.length) return 0;
    await db.insert(notifications).values(rows);
    if (event === "order.placed" && cfg.whatsapp.confirmButtons && rows.some((r) => r.channel === "WHATSAPP")) await db.update(orders).set({ whatsappState: "REQUEST_PENDING" }).where(eq(orders.id, o.id));
    kick();
    return rows.length;
  } catch (e) {
    await captureError(e, { source: "job", route: `notify:queue ${event}` });
    return 0;
  }
}

let running = false;
/** Starts sending in the background (the server process is long-lived). Tests call processOutbox directly. */
export function kick() {
  if (process.env.NODE_ENV === "test" || running) return;
  running = true;
  setTimeout(() => { processOutbox().catch((e) => captureError(e, { source: "job", route: "notify:outbox" })).finally(() => { running = false; }); }, 50);
}

type Row = typeof notifications.$inferSelect;

async function deliver(n: Row) {
  const p = n.payload as unknown as Payload;
  const event = n.template as EventKey;
  if (n.channel === "EMAIL") return sendConfiguredEmail({ to: n.recipient, ...renderEmail(event, p) });
  const orderNumber = p.orderNumber;
  return sendWhatsAppTemplate(n.recipient, event, p, { orderNumber });
}

/** Sends due messages. Each row is claimed first (so two workers never send the same one), then marked sent or retried with a delay. */
export async function processOutbox(limit = 20): Promise<{ sent: number; failed: number; skipped: number }> {
  const claimed = await db.execute<Row & { run_after: Date }>(sql`
    UPDATE notifications SET attempts = attempts + 1, run_after = now() + interval '10 minutes'
    WHERE id IN (SELECT id FROM notifications WHERE status = 'PENDING' AND run_after <= now() ORDER BY run_after LIMIT ${limit} FOR UPDATE SKIP LOCKED)
    RETURNING id, channel, recipient, template, payload, attempts, order_id AS "orderId"`);
  const out = { sent: 0, failed: 0, skipped: 0 };
  for (const raw of claimed.rows) {
    const n = raw as unknown as Row;
    try {
      const r = await deliver(n);
      await db.update(notifications).set({ status: "SENT", sentAt: new Date(), providerMessageId: r.id || null, lastError: null }).where(eq(notifications.id, n.id));
      if (n.channel === "WHATSAPP" && n.template === "order.placed" && n.orderId) await db.update(orders).set({ whatsappState: "REQUEST_SENT", whatsappSentAt: new Date() }).where(and(eq(orders.id, n.orderId), eq(orders.whatsappState, "REQUEST_PENDING")));
      out.sent++;
    } catch (e) {
      const msg = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      if (e instanceof NotConfigured) {
        await db.update(notifications).set({ status: "SKIPPED", lastError: msg }).where(eq(notifications.id, n.id));
        out.skipped++;
      } else if (n.attempts >= MAX_ATTEMPTS) {
        log.warn("notification_failed", { channel: n.channel, template: n.template, error: msg });
        await db.update(notifications).set({ status: "FAILED", lastError: msg }).where(eq(notifications.id, n.id));
        if (n.channel === "WHATSAPP" && n.template === "order.placed" && n.orderId) await db.update(orders).set({ whatsappState: "SEND_FAILED" }).where(and(eq(orders.id, n.orderId), eq(orders.whatsappState, "REQUEST_PENDING")));
        out.failed++;
      } else {
        await db.update(notifications).set({ lastError: msg, runAfter: new Date(Date.now() + BACKOFF_MIN[Math.min(n.attempts - 1, BACKOFF_MIN.length - 1)] * 60_000) }).where(eq(notifications.id, n.id));
        out.failed++;
      }
    }
  }
  return out;
}

export async function listNotifications(limit = 100) {
  return db.select().from(notifications).orderBy(desc(notifications.createdAt)).limit(limit);
}

/** Puts failed or skipped messages back in the queue (Owner action). */
export async function retryNotifications(ids?: string[]) {
  const where = ids?.length ? and(inArray(notifications.status, ["FAILED", "SKIPPED"]), inArray(notifications.id, ids)) : inArray(notifications.status, ["FAILED", "SKIPPED"]);
  const rows = await db.update(notifications).set({ status: "PENDING", attempts: 0, runAfter: new Date(), lastError: null }).where(where).returning({ id: notifications.id });
  if (rows.length) kick();
  return rows.length;
}
