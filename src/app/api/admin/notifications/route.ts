import { adminRoute, parseBody } from "@/lib/admin/route";
import { db } from "@/lib/db";
import { auditLogs } from "@/db/schema";
import { appUrl } from "@/lib/email/send";
import { json } from "@/lib/http";
import { getNotifyConfig, notifyInputSchema, saveNotifyConfig, secretsPresent } from "@/lib/notifications/config";

export const dynamic = "force-dynamic";

const view = async () => ({ config: await getNotifyConfig(), secrets: await secretsPresent(), webhookUrl: `${appUrl()}/api/webhooks/whatsapp` });

export const GET = (req: Request) => adminRoute(req, async () => json(await view()), ["OWNER"]);

/** Owner only. Secrets are encrypted before saving and are never sent back. */
export const PUT = (req: Request) =>
  adminRoute(req, async ({ actor }) => {
    const body = await parseBody(req, notifyInputSchema);
    if (body instanceof Response) return body;
    const { changedSecrets } = await saveNotifyConfig(body);
    const { secrets: _omit, ...rest } = body; void _omit;
    await db.insert(auditLogs).values({ actorUserId: actor.id, action: "notifications.settings", entity: "setting", entityId: "notify", before: null, after: { ...rest, changedSecrets } as never, ip: actor.ip ?? null });
    return json(await view());
  }, ["OWNER"]);
