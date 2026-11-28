import { captureError, ctxOf } from "@/lib/error-log";
import { NextResponse } from "next/server";
import { validateSession, type SessionUser } from "@/lib/auth/sessions";
import { ServiceError } from "@/lib/errors";
import { clientIp, json, readCookie, sameOrigin, sessionTokenFrom } from "@/lib/http";
import { hit } from "@/lib/rate-limit";
import { CART_COOKIE, CART_COOKIE_DAYS, findCartId, getOrCreateCartId, mergeGuestCart, newGuestToken } from "./service";

type Ctx = { cartId: string | null; ensureCart: () => Promise<string>; user: SessionUser | null };

const cookieOpts = { httpOnly: true, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production", path: "/" };

/**
 * Resolves whose cart this is (signed-in user, else the guest cookie), merges a leftover guest cart
 * into a signed-in user's cart, and sets/clears the cart cookie on the response when needed.
 */
export async function cartRoute(req: Request, handler: (c: Ctx) => Promise<Response>) {
  if (req.method !== "GET" && !sameOrigin(req)) return json({ error: "Forbidden" }, 403);
  const user = await validateSession(sessionTokenFrom(req));
  if (user && user.role !== "CUSTOMER") return json({ error: "Owner and staff accounts do not use the shopping cart" }, 403);
  const guest = readCookie(req, CART_COOKIE);
  let newToken: string | null = null;
  let clearGuest = false;

  if (user && guest) { await mergeGuestCart(user.id, guest); clearGuest = true; }

  let cartId: string | null = user ? await findCartId({ userId: user.id }) : guest ? await findCartId({ guestToken: guest }) : null;
  const ensureCart = async () => {
    if (cartId) return cartId;
    if (user) return (cartId = await getOrCreateCartId({ userId: user.id }));
    const rl = await hit(`cart:new:${clientIp(req)}`, 30, 3600);
    if (!rl.allowed) throw new ServiceError(429, "Too many carts created. Try again later.");
    const token = guest ?? (newToken = newGuestToken());
    return (cartId = await getOrCreateCartId({ guestToken: token }));
  };

  let res: Response;
  try {
    res = await handler({ cartId, ensureCart, user });
  } catch (e) {
    if (e instanceof ServiceError) res = json({ error: e.message, ...(e.fields ? { fields: e.fields } : {}) }, e.status);
    else { await captureError(e, ctxOf(req)); res = json({ error: "Server error" }, 500); }
  }
  if (res instanceof NextResponse) {
    if (newToken) res.cookies.set(CART_COOKIE, newToken, { ...cookieOpts, maxAge: CART_COOKIE_DAYS * 86400 });
    else if (clearGuest) res.cookies.set(CART_COOKIE, "", { ...cookieOpts, maxAge: 0 });
  }
  return res;
}
