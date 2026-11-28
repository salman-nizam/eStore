import { adminRoute, parseBody } from "@/lib/admin/route";
import { db } from "@/lib/db";
import { auditLogs } from "@/db/schema";
import { json } from "@/lib/http";
import { setSetting } from "@/lib/settings";
import { KEYS, getStoreSettings, storeSettingsSchema } from "@/lib/store-config";

export const dynamic = "force-dynamic";

export const GET = (req: Request) => adminRoute(req, async () => json(await getStoreSettings()), ["OWNER"]);

/** Owner only: store name, shipping, payment methods and bank details. */
export const PUT = (req: Request) =>
  adminRoute(
    req,
    async ({ actor }) => {
      const body = await parseBody(req, storeSettingsSchema);
      if (body instanceof Response) return body;
      const before = await getStoreSettings();
      await setSetting(KEYS.name, body.name);
      await setSetting(KEYS.shipping, body.shipping);
      await setSetting(KEYS.bank, body.bank);
      await setSetting(KEYS.payments, body.payments);
      await setSetting(KEYS.returns, body.returns);
      await db.insert(auditLogs).values({ actorUserId: actor.id, action: "store.settings", entity: "setting", entityId: "store", before, after: body, ip: actor.ip ?? null });
      return json(await getStoreSettings());
    },
    ["OWNER"],
  );
