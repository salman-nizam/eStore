import { z } from "zod";
import { adminRoute, parseBody } from "@/lib/admin/route";
import { db } from "@/lib/db";
import { auditLogs } from "@/db/schema";
import { json } from "@/lib/http";
import { setSetting } from "@/lib/settings";
import { ALERT_SETTING, alertRecipient, alertsEnabled } from "@/lib/error-log";

export const dynamic = "force-dynamic";
const schema = z.object({ enabled: z.boolean() });

export const GET = (req: Request) => adminRoute(req, async () => json({ enabled: await alertsEnabled(), recipient: await alertRecipient() }), ["OWNER"]);

/** Owner only: turn error-alert emails on or off. */
export const PUT = (req: Request) =>
  adminRoute(req, async ({ actor }) => {
    const body = await parseBody(req, schema);
    if (body instanceof Response) return body;
    const before = { enabled: await alertsEnabled() };
    await setSetting(ALERT_SETTING, body);
    await db.insert(auditLogs).values({ actorUserId: actor.id, action: "errors.alerts", entity: "setting", entityId: ALERT_SETTING, before, after: body, ip: actor.ip ?? null });
    return json(body);
  }, ["OWNER"]);
