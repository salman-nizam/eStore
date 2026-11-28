import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

export type RateResult = { allowed: boolean; count: number; retryAfterSeconds: number };

/** Fixed-window counter stored in PostgreSQL (atomic upsert, no Redis needed). */
export async function hit(key: string, limit: number, windowSeconds: number): Promise<RateResult> {
  const res = await db.execute<{ count: number; window_start: Date }>(sql`
    INSERT INTO rate_limit_buckets (key, count, window_start)
    VALUES (${key}, 1, now())
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN rate_limit_buckets.window_start < now() - make_interval(secs => ${windowSeconds})
                   THEN 1 ELSE rate_limit_buckets.count + 1 END,
      window_start = CASE WHEN rate_limit_buckets.window_start < now() - make_interval(secs => ${windowSeconds})
                          THEN now() ELSE rate_limit_buckets.window_start END
    RETURNING count, window_start`);
  const row = res.rows[0];
  const elapsed = (Date.now() - new Date(row.window_start).getTime()) / 1000;
  return {
    allowed: row.count <= limit,
    count: row.count,
    retryAfterSeconds: Math.max(1, Math.ceil(windowSeconds - elapsed)),
  };
}

/** Housekeeping: drop buckets whose window is long over. */
export async function purgeExpired(olderThanSeconds = 86400) {
  await db.execute(sql`DELETE FROM rate_limit_buckets WHERE window_start < now() - make_interval(secs => ${olderThanSeconds})`);
}
