import { captureError, ctxOf } from "@/lib/error-log";
import { validateSession } from "@/lib/auth/sessions";
import { cancelOrder } from "@/lib/checkout/service";
import { ServiceError } from "@/lib/errors";
import { json, sameOrigin, sessionTokenFrom } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ orderNumber: string }> }) {
  if (!sameOrigin(req)) return json({ error: "Forbidden" }, 403);
  const { orderNumber } = await ctx.params;
  const body = (await req.json().catch(() => null)) as { key?: unknown } | null;
  const user = await validateSession(sessionTokenFrom(req));
  try {
    await cancelOrder(orderNumber, { user, key: typeof body?.key === "string" ? body.key : null });
    return json({ ok: true });
  } catch (e) {
    if (e instanceof ServiceError) return json({ error: e.message }, e.status);
    await captureError(e, ctxOf(req));
    return json({ error: "Server error" }, 500);
  }
}
