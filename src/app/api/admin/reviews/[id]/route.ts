import { z } from "zod";
import { adminRoute, parseBody } from "@/lib/admin/route";
import { json } from "@/lib/http";
import { hideSchema } from "@/lib/reviews/schemas";
import { setReviewHidden } from "@/lib/reviews/service";

export const dynamic = "force-dynamic";

/** Hide a review from the store, or show it again. Owner, or staff with "Moderate reviews". */
export const PATCH = (req: Request, ctx: { params: Promise<{ id: string }> }) =>
  adminRoute(req, async ({ actor }) => {
    const id = z.string().uuid().safeParse((await ctx.params).id);
    if (!id.success) return json({ error: "Review not found" }, 404);
    const body = await parseBody(req, hideSchema);
    if (body instanceof Response) return body;
    await setReviewHidden(id.data, body.hidden, body.reason, actor);
    return json({ ok: true });
  }, ["OWNER", "STAFF"], "reviews.moderate");
