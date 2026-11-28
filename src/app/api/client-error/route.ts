import { captureError } from "@/lib/error-log";
import { clientIp, json, sameOrigin } from "@/lib/http";
import { hit } from "@/lib/rate-limit";

/** Browser-side crashes (from the error pages). Recorded for the Owner to see; never emailed. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: "Forbidden" }, 403);
  if (!(await hit(`client-error:${clientIp(req)}`, 10, 600)).allowed) return json({ ok: true }); // quietly drop floods
  const b = (await req.json().catch(() => null)) as { message?: unknown; stack?: unknown; path?: unknown } | null;
  const err = new Error(typeof b?.message === "string" ? b.message.slice(0, 300) : "Unknown browser error");
  err.name = "BrowserError";
  err.stack = typeof b?.stack === "string" ? b.stack.slice(0, 2000) : undefined;
  await captureError(err, { source: "client", route: typeof b?.path === "string" ? b.path.slice(0, 200).split("?")[0] : undefined });
  return json({ ok: true });
}
