import { createHash } from "crypto";
import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { errorLogs, users } from "@/db/schema";
import { log } from "@/lib/log";
import { getSetting } from "@/lib/settings";
import { hit } from "@/lib/rate-limit";

export type ErrorSource = "api" | "page" | "job" | "webhook" | "client" | "process";
export type ErrorContext = { source: ErrorSource; route?: string; method?: string };

export const ALERT_SETTING = "errors.alerts";
export const ALERT_REPEAT_MINUTES = 60; // the same problem emails at most once an hour
export const ALERT_MAX_PER_HOUR = 20; // and never more than this many error emails in total per hour

export const alertsEnabled = async () => (await getSetting<{ enabled?: boolean }>(ALERT_SETTING, {})).enabled !== false;

/** Drizzle's "Failed query: … params: …" messages carry customer data in the params; keep only the query part. */
export function safeMessage(e: unknown): string {
  const raw = e instanceof Error ? e.message : typeof e === "string" ? e : "Unknown error";
  return raw.replace(/\s*params:[\s\S]*$/i, "").slice(0, 600);
}

const normalize = (m: string) => m.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "<id>").replace(/\d+/g, "<n>");
export const fingerprintOf = (name: string, message: string, ctx: ErrorContext) =>
  createHash("sha1").update([ctx.source, ctx.route ?? "", name, normalize(message)].join("|")).digest("hex");

export const ctxOf = (req: Request): ErrorContext => ({ source: "api", route: new URL(req.url).pathname, method: req.method });

const pending = new Set<Promise<unknown>>();
/** Waits for in-flight alert emails (used by tests and by shutdown). */
export const settleAlerts = async () => { await Promise.allSettled([...pending]); };

/**
 * Records an error (counted per distinct problem, so a loop of 10,000 identical failures is one row)
 * and, when alerts are on, emails the Owner. Never throws and never recurses: a failure here is only logged.
 */
export async function captureError(err: unknown, ctx: ErrorContext): Promise<void> {
  try {
    const name = err instanceof Error ? err.name : "Error";
    const message = safeMessage(err);
    const stack = err instanceof Error && err.stack ? err.stack.split("\n").slice(0, 12).join("\n").replace(/\s*params:[\s\S]*?(?=\n\s+at )/i, "").slice(0, 4000) : null;
    log.error("error", { source: ctx.source, route: ctx.route, method: ctx.method, name, message, stack });
    const fingerprint = fingerprintOf(name, message, ctx);
    const [row] = await db
      .insert(errorLogs)
      .values({ fingerprint, source: ctx.source, route: ctx.route ?? null, method: ctx.method ?? null, name, message, stack })
      .onConflictDoUpdate({
        target: errorLogs.fingerprint,
        set: { count: sql`${errorLogs.count} + 1`, lastSeenAt: new Date(), status: "OPEN", resolvedAt: null, resolvedById: null, stack },
      })
      .returning({ id: errorLogs.id });
    if (ctx.source === "client") return; // browser-side problems are listed on the screen but never emailed
    const p = alertOwner(row.id).catch((e) => log.warn("error_alert_failed", { message: safeMessage(e) }));
    pending.add(p);
    void p.finally(() => pending.delete(p));
  } catch (e) {
    log.warn("error_capture_failed", { message: safeMessage(e) });
  }
}

export async function alertRecipient(): Promise<string | null> {
  const { getNotifyConfig } = await import("@/lib/notifications/config");
  const cfg = await getNotifyConfig();
  if (cfg.owner.alertEmail) return cfg.owner.alertEmail;
  const [o] = await db.select({ email: users.email }).from(users).where(and(eq(users.role, "OWNER"), eq(users.status, "ACTIVE"))).orderBy(users.createdAt).limit(1);
  return o?.email ?? null;
}

async function alertOwner(id: string) {
  if (!(await alertsEnabled())) return;
  // Atomic claim: only one process wins the right to alert for this problem within the hour.
  const [claimed] = await db
    .update(errorLogs)
    .set({ lastAlertedAt: new Date() })
    .where(and(eq(errorLogs.id, id), or(isNull(errorLogs.lastAlertedAt), lt(errorLogs.lastAlertedAt, sql`now() - make_interval(mins => ${ALERT_REPEAT_MINUTES})`))))
    .returning();
  if (!claimed) return;
  if (!(await hit("error-alert-global", ALERT_MAX_PER_HOUR, 3600)).allowed) { log.warn("error_alert_suppressed", { reason: "hourly cap" }); return; }
  const to = await alertRecipient();
  if (!to) { log.warn("error_alert_skipped", { reason: "no owner email" }); return; }
  await sendErrorEmail(to, claimed);
}

export async function sendErrorEmail(to: string, e: { message: string; name: string; source: string; route: string | null; method: string | null; count: number; stack: string | null; id: string }, test = false) {
  const { sendEmail, appUrl } = await import("@/lib/email/send");
  const { getStoreSettings } = await import("@/lib/store-config");
  const store = (await getStoreSettings()).name;
  let link = "";
  try { link = `${appUrl()}/admin/errors`; } catch { /* APP_URL unset in production: send without a link */ }
  const where = [e.source, e.method, e.route].filter(Boolean).join(" ");
  const text = [
    test ? "This is a TEST alert. Real alerts look like this." : `Something went wrong on your store (${store}).`,
    "",
    `Where:    ${where || "-"}`,
    `Error:    ${e.name}: ${e.message}`,
    `Times:    ${e.count} so far`,
    `When:     ${new Date().toISOString()}`,
    "",
    e.stack ? `Technical detail:\n${e.stack}` : "",
    "",
    link ? `See all errors and mark them resolved: ${link}` : "",
    `You get at most one email per problem per hour. Turn alerts off in Admin > Errors.`,
  ].filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n");
  await sendEmail({ to, subject: `${test ? "[TEST] " : ""}[${store}] Error: ${e.message.slice(0, 80)}`, text });
}
