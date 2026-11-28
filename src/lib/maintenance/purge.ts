import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

const count = async (q: ReturnType<typeof sql>) => (await db.execute(q)).rowCount ?? 0;

/**
 * Housekeeping that keeps the database small. Removes only data nobody can use any more:
 * expired sessions, used/expired password-reset links, old rate-limit counters, error-log entries older than 90 days, and guest carts
 * nobody has touched for 30 days. Orders, customers, reviews and the audit trail are never touched.
 */
export async function purgeStale() {
  return {
    sessions: await count(sql`DELETE FROM sessions WHERE expires_at < now()`),
    resetTokens: await count(sql`DELETE FROM password_reset_tokens WHERE expires_at < now() - interval '7 days' OR used_at < now() - interval '7 days'`),
    rateLimits: await count(sql`DELETE FROM rate_limit_buckets WHERE window_start < now() - interval '2 days'`),
    errorLogs: await count(sql`DELETE FROM error_logs WHERE last_seen_at < now() - interval '90 days'`),
    guestCarts: await count(sql`DELETE FROM carts WHERE user_id IS NULL AND updated_at < now() - interval '30 days'`),
  };
}
