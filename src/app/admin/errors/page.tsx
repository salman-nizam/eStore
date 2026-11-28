import { desc, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { errorLogs } from "@/db/schema";
import { requirePageUser } from "@/lib/auth/page-guard";
import { alertRecipient, alertsEnabled } from "@/lib/error-log";
import ErrorsPanel from "@/components/admin/ErrorsPanel";

export const dynamic = "force-dynamic";
export const metadata = { title: "Errors" };

export default async function AdminErrors() {
  await requirePageUser(["OWNER"]);
  const [rows, [{ last24 }], enabled, recipient] = await Promise.all([
    db.select().from(errorLogs).orderBy(desc(errorLogs.lastSeenAt)).limit(200),
    db.select({ last24: sql<number>`count(*) filter (where last_seen_at > now() - interval '24 hours' and status = 'OPEN')::int` }).from(errorLogs),
    alertsEnabled(),
    alertRecipient(),
  ]);
  const items = rows.map((r) => ({ id: r.id, source: r.source, route: r.route, method: r.method, name: r.name, message: r.message, stack: r.stack, count: r.count, firstSeen: r.firstSeenAt.toISOString(), lastSeen: r.lastSeenAt.toISOString(), status: r.status }));
  return (
    <main>
      <h1 className="mb-1 text-2xl font-bold">Errors</h1>
      <p className="mb-4 text-muted">Problems the store ran into. The same problem is listed once with a count. Open problems from the last 24 hours: <strong>{last24}</strong>. Entries older than 90 days are removed automatically.</p>
      <ErrorsPanel items={items} alerts={{ enabled, recipient }} />
    </main>
  );
}
