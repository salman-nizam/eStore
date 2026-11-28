import { z } from "zod";
import { adminRoute, parseBody } from "@/lib/admin/route";
import { json } from "@/lib/http";
import { retryNotifications } from "@/lib/notifications/outbox";

export const dynamic = "force-dynamic";

export const POST = (req: Request) =>
  adminRoute(req, async () => {
    const body = await parseBody(req, z.object({ ids: z.array(z.string().uuid()).max(200).optional() }));
    if (body instanceof Response) return body;
    return json({ requeued: await retryNotifications(body.ids) });
  }, ["OWNER"]);
