import { adminRoute, parseBody } from "@/lib/admin/route";
import { json } from "@/lib/http";
import { hit } from "@/lib/rate-limit";
import { ServiceError } from "@/lib/errors";
import { reviewSchema } from "@/lib/reviews/schemas";
import { submitReview } from "@/lib/reviews/service";

export const dynamic = "force-dynamic";

/** A signed-in customer writes (or replaces) their review of a product they received. */
export const POST = (req: Request) =>
  adminRoute(req, async ({ user }) => {
    const rl = await hit(`review:${user.id}`, 20, 3600);
    if (!rl.allowed) throw new ServiceError(429, "Too many reviews. Please try again later.");
    const body = await parseBody(req, reviewSchema);
    if (body instanceof Response) return body;
    await submitReview(user, body);
    return json({ ok: true }, 201);
  }, ["CUSTOMER"]);
