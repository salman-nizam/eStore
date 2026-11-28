import { adminRoute } from "@/lib/admin/route";
import { db } from "@/lib/db";
import { auditLogs } from "@/db/schema";
import { normalizeRange, ordersCsv } from "@/lib/reports/service";

export const dynamic = "force-dynamic";

/** Orders as a CSV file for a date range. Owner only (it contains customer names and phone numbers). */
export const GET = (req: Request) =>
  adminRoute(req, async ({ actor }) => {
    const u = new URL(req.url);
    const { from, to } = normalizeRange(u.searchParams.get("from"), u.searchParams.get("to"));
    const body = await ordersCsv(from, to);
    await db.insert(auditLogs).values({ actorUserId: actor.id, action: "report.export", entity: "report", entityId: "orders", after: { from, to }, ip: actor.ip ?? null });
    return new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="orders-${from}-to-${to}.csv"`, "Cache-Control": "no-store" } });
  }, ["OWNER"]);
