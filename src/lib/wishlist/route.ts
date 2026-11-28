import { captureError, ctxOf } from "@/lib/error-log";
import { requireUser } from "@/lib/auth/guard";
import type { SessionUser } from "@/lib/auth/sessions";
import { ServiceError } from "@/lib/errors";
import { json, sameOrigin } from "@/lib/http";
import { getStorefrontConfig } from "@/lib/storefront-config";

/** Signed-in customers only, and only while the Owner has the Wishlist feature switched on. */
export async function wishlistRoute(req: Request, handler: (u: SessionUser) => Promise<Response>) {
  if (req.method !== "GET" && !sameOrigin(req)) return json({ error: "Forbidden" }, 403);
  if (!(await getStorefrontConfig()).features.wishlist) return json({ error: "Not found" }, 404);
  const user = await requireUser(req, ["CUSTOMER"]);
  if (user instanceof Response) return user;
  try {
    return await handler(user);
  } catch (e) {
    if (e instanceof ServiceError) return json({ error: e.message }, e.status);
    await captureError(e, ctxOf(req));
    return json({ error: "Server error" }, 500);
  }
}
