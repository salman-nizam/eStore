import { captureError } from "@/lib/error-log";
import { log } from "@/lib/log";
import { timingSafeEqual } from "crypto";
import { json } from "@/lib/http";
import { processOutbox } from "@/lib/notifications/outbox";

export const dynamic = "force-dynamic";

/** For a scheduler (cron) that retries queued messages: POST with `Authorization: Bearer <CRON_SECRET>`. Off unless CRON_SECRET is set. */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return json({ error: "Not found" }, 404);
  const got = Buffer.from((req.headers.get("authorization") ?? "").replace(/^Bearer /, ""));
  const want = Buffer.from(secret);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return json({ error: "Unauthorized" }, 401);
  try {
    const r = await processOutbox(50);
    log.info("job_done", { job: "notifications", result: r });
    return json(r);
  } catch (e) {
    await captureError(e, { source: "job", route: "/api/jobs/notifications", method: "POST" });
    return json({ error: "Server error" }, 500);
  }
}
