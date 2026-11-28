import { eq } from "drizzle-orm";
import { adminRoute } from "@/lib/admin/route";
import { db } from "@/lib/db";
import { auditLogs, errorLogs } from "@/db/schema";
import { ServiceError } from "@/lib/errors";
import { json } from "@/lib/http";

/** Owner only: mark one problem as dealt with. It reopens by itself if it happens again. */
export const POST = (req: Request, ctx: { params: Promise<{ id: string }> }) =>
  adminRoute(req, async ({ actor }) => {
    const { id } = await ctx.params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ServiceError(404, "Not found");
    const [row] = await db.update(errorLogs).set({ status: "RESOLVED", resolvedAt: new Date(), resolvedById: actor.id }).where(eq(errorLogs.id, id)).returning({ id: errorLogs.id });
    if (!row) throw new ServiceError(404, "Not found");
    await db.insert(auditLogs).values({ actorUserId: actor.id, action: "errors.resolve", entity: "error_log", entityId: id, ip: actor.ip ?? null });
    return json({ ok: true });
  }, ["OWNER"]);
