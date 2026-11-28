import { captureError, ctxOf } from "@/lib/error-log";
import { z } from "zod";
import { validateSession } from "@/lib/auth/sessions";
import { ownsOrder } from "@/lib/checkout/service";
import { ServiceError } from "@/lib/errors";
import { json, sameOrigin, sessionTokenFrom } from "@/lib/http";
import { customerCancelReturn } from "@/lib/returns/service";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ orderNumber: string; id: string }> }) {
  if (!sameOrigin(req)) return json({ error: "Forbidden" }, 403);
  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success) return json({ error: "Not found" }, 404);
  const body = (await req.json().catch(() => null)) as { key?: unknown } | null;
  const key = typeof body?.key === "string" ? body.key : null;
  const user = await validateSession(sessionTokenFrom(req));
  try {
    await customerCancelReturn(id, (o) => ownsOrder(o, { user, key }), user?.id ?? null);
    return json({ ok: true });
  } catch (e) {
    if (e instanceof ServiceError) return json({ error: e.message }, e.status);
    await captureError(e, ctxOf(req));
    return json({ error: "Server error" }, 500);
  }
}
