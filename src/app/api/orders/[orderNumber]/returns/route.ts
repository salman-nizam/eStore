import { captureError, ctxOf } from "@/lib/error-log";
import { z } from "zod";
import { validateSession } from "@/lib/auth/sessions";
import { ownsOrder } from "@/lib/checkout/service";
import { ServiceError } from "@/lib/errors";
import { clientIp, json, sameOrigin, sessionTokenFrom } from "@/lib/http";
import { hit } from "@/lib/rate-limit";
import { requestReturn } from "@/lib/returns/service";

export const dynamic = "force-dynamic";

const schema = z.object({
  key: z.string().max(64).nullish(),
  items: z.array(z.object({ orderItemId: z.string().uuid(), quantity: z.number().int().min(0).max(1000) })).min(1).max(50),
  reason: z.string().max(30),
  details: z.string().trim().max(500).nullish(),
});

/** A customer (or a guest holding the order link) asks to return items from a delivered order. */
export async function POST(req: Request, ctx: { params: Promise<{ orderNumber: string }> }) {
  if (!sameOrigin(req)) return json({ error: "Forbidden" }, 403);
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, 400);
  if (!(await hit(`return:${clientIp(req)}`, 20, 3600)).allowed) return json({ error: "Too many requests. Try again later." }, 429);
  const user = await validateSession(sessionTokenFrom(req));
  if (user && user.role !== "CUSTOMER") return json({ error: "Not allowed" }, 403);
  try {
    const r = await requestReturn((await ctx.params).orderNumber, parsed.data, { type: "customer", user }, (o) => ownsOrder(o, { user, key: parsed.data.key ?? null }));
    return json({ id: r.id, number: r.number }, 201);
  } catch (e) {
    if (e instanceof ServiceError) return json({ error: e.message, fields: e.fields }, e.status);
    await captureError(e, ctxOf(req));
    return json({ error: "Server error" }, 500);
  }
}
