import { adminRoute, parseBody } from "@/lib/admin/route";
import { db } from "@/lib/db";
import { auditLogs } from "@/db/schema";
import { json } from "@/lib/http";
import { SETTING_KEY, configSchema, getStorefrontConfig } from "@/lib/storefront-config";
import { setSetting } from "@/lib/settings";

export const dynamic = "force-dynamic";

export const GET = (req: Request) => adminRoute(req, async () => json(await getStorefrontConfig()), ["OWNER"]);

/** Owner only: choose which homepage blocks and store features customers see. */
export const PUT = (req: Request) =>
  adminRoute(
    req,
    async ({ actor }) => {
      const body = await parseBody(req, configSchema);
      if (body instanceof Response) return body;
      const before = await getStorefrontConfig();
      await setSetting(SETTING_KEY, body);
      await db.insert(auditLogs).values({ actorUserId: actor.id, action: "storefront.visibility", entity: "setting", entityId: SETTING_KEY, before, after: body, ip: actor.ip ?? null });
      return json(body);
    },
    ["OWNER"],
  );
