import { z } from "zod";
import { adminRoute, parseBody } from "@/lib/admin/route";
import { ServiceError } from "@/lib/errors";
import { json } from "@/lib/http";
import { hit } from "@/lib/rate-limit";
import { normalizeEmail, normalizeMobile } from "@/lib/auth/identifiers";
import { EVENT_KEYS, toWhatsAppNumber, type EventKey } from "@/lib/notifications/events";
import { NotConfigured, sendConfiguredEmail, sendWhatsAppTemplate } from "@/lib/notifications/senders";
import { getStoreName } from "@/lib/store-config";

export const dynamic = "force-dynamic";

const schema = z.object({ channel: z.enum(["email", "whatsapp"]), to: z.string().trim().min(3).max(254), event: z.string().optional() });

/** Sends a real test message with the saved settings and reports exactly what happened. */
export const POST = (req: Request) =>
  adminRoute(req, async ({ user }) => {
    const body = await parseBody(req, schema);
    if (body instanceof Response) return body;
    if (!(await hit(`notify-test:${user.id}`, 10, 3600)).allowed) throw new ServiceError(429, "Too many test messages. Try again later.");
    const store = await getStoreName();
    try {
      if (body.channel === "email") {
        const to = normalizeEmail(body.to);
        if (!to) return json({ ok: false, error: "Enter a valid email address" }, 400);
        const r = await sendConfiguredEmail({ to, subject: `Test email from ${store}`, text: `This is a test email from ${store}. If you can read this, your email settings work.` });
        return json({ ok: true, message: `Sent to ${to}${r.id ? ` (message id ${r.id})` : ""}. Check that inbox.` });
      }
      const mobile = normalizeMobile(body.to);
      if (!mobile) return json({ ok: false, error: "Enter a valid Pakistani mobile number" }, 400);
      const event = (EVENT_KEYS.includes(body.event as EventKey) ? body.event : "order.confirmed") as EventKey;
      const r = await sendWhatsAppTemplate(toWhatsAppNumber(mobile), event, { storeName: store, name: "Test", customerName: "Test", orderNumber: "TEST-0001", total: "Rs. 1,000", courier: "TCS", tracking: "TEST123", returnCode: "RT-0000", amount: "Rs. 500" });
      return json({ ok: true, message: `WhatsApp accepted the message${r.id ? ` (id ${r.id})` : ""}. It should arrive shortly.` });
    } catch (e) {
      const text = e instanceof Error ? e.message : "Failed";
      return json({ ok: false, error: e instanceof NotConfigured ? text : `The test failed: ${text}` }, 400);
    }
  }, ["OWNER"]);
