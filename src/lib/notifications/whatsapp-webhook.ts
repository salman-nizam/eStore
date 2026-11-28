import { log } from "@/lib/log";
import { createHmac, timingSafeEqual } from "crypto";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { notifications, orders, orderStatusHistory, webhookEvents } from "@/db/schema";
import { cancelPending } from "@/lib/checkout/service";
import { getSecrets } from "./config";
import { toWhatsAppNumber } from "./events";

export function signatureValid(raw: string, header: string | null, appSecret: string): boolean {
  if (!header?.startsWith("sha256=")) return false;
  const want = createHmac("sha256", appSecret).update(raw).digest();
  const got = Buffer.from(header.slice(7), "hex");
  return got.length === want.length && timingSafeEqual(got, want);
}

/** Records an event id once; returns false when we have seen it before (Meta delivers at least once). */
async function firstTime(externalId: string, payload: unknown) {
  const r = await db.insert(webhookEvents).values({ provider: "whatsapp", externalId, payload: payload as never }).onConflictDoNothing().returning({ id: webhookEvents.id });
  return r.length > 0;
}

type Value = {
  statuses?: { id: string; status: string; errors?: { title?: string; message?: string }[] }[];
  messages?: { id: string; from: string; type: string; button?: { payload?: string }; interactive?: { button_reply?: { id?: string } } }[];
};

async function handleReply(from: string, payload: string) {
  const m = /^(CONFIRM|CANCEL):([A-Za-z0-9-]{3,40})$/.exec(payload);
  if (!m) return;
  const [o] = await db.select().from(orders).where(eq(orders.orderNumber, m[2]));
  if (!o || toWhatsAppNumber(o.customerMobile) !== from.replace(/\D/g, "")) return; // only the number that placed the order may answer for it
  if (m[1] === "CONFIRM") {
    await db.update(orders).set({ whatsappState: "CONFIRMED_BY_CUSTOMER", updatedAt: new Date() }).where(eq(orders.id, o.id));
    await db.insert(orderStatusHistory).values({ orderId: o.id, fromStatus: o.status, toStatus: o.status, actorUserId: null, note: "Customer confirmed the order on WhatsApp" });
  } else {
    await db.update(orders).set({ whatsappState: "CANCELLED_BY_CUSTOMER", updatedAt: new Date() }).where(eq(orders.id, o.id));
    await db.insert(orderStatusHistory).values({ orderId: o.id, fromStatus: o.status, toStatus: o.status, actorUserId: null, note: "Customer asked to cancel on WhatsApp" });
    await cancelPending(o.id, null, "Cancelled by customer on WhatsApp").catch(() => undefined); // already confirmed or paid orders stay; staff see the note
  }
}

/** Returns an HTTP status for Meta. Anything invalid is refused before it is read. */
export async function handleWhatsAppWebhook(raw: string, signature: string | null): Promise<number> {
  const secret = (await getSecrets()).waAppSecret;
  if (!secret || !signatureValid(raw, signature, secret)) { log.warn("webhook_rejected", { webhook: "whatsapp", reason: secret ? "bad signature" : "no app secret saved" }); return 401; }
  let body: { entry?: { changes?: { value?: Value }[] }[] };
  try { body = JSON.parse(raw); } catch { return 400; }
  for (const e of body.entry ?? []) for (const c of e.changes ?? []) {
    const v = c.value ?? {};
    for (const s of v.statuses ?? []) {
      if (!(await firstTime(`status:${s.id}:${s.status}`, s))) continue;
      if (s.status === "failed") await db.update(notifications).set({ status: "FAILED", lastError: (s.errors?.[0]?.message ?? s.errors?.[0]?.title ?? "WhatsApp reported a delivery failure").slice(0, 500) }).where(eq(notifications.providerMessageId, s.id));
    }
    for (const m of v.messages ?? []) {
      if (!(await firstTime(`message:${m.id}`, m))) continue;
      const payload = m.button?.payload ?? m.interactive?.button_reply?.id;
      if (payload) await handleReply(m.from, payload);
    }
  }
  return 200;
}
