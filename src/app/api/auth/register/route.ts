import { createSession } from "@/lib/auth/sessions";
import { registerCustomer, registerSchema } from "@/lib/auth/service";
import { clientIp, json, readCookie, sameOrigin, setSessionCookie } from "@/lib/http";
import { CART_COOKIE, mergeGuestCart } from "@/lib/cart/service";
import { hit } from "@/lib/rate-limit";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: "Forbidden" }, 403);
  const ip = clientIp(req);
  const rl = await hit(`register:ip:${ip}`, 10, 3600);
  if (!rl.allowed) return json({ error: "Too many attempts. Try again later." }, 429, { "Retry-After": String(rl.retryAfterSeconds) });

  const body = registerSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) {
    const fields = Object.fromEntries(body.error.issues.map((i) => [String(i.path[0] ?? "form"), i.message]));
    return json({ error: "Please fix the highlighted fields", fields }, 400);
  }
  const result = await registerCustomer(body.data);
  if (!result.ok) return json({ error: result.message }, result.status);

  const { token } = await createSession(result.value.id, { ip, userAgent: req.headers.get("user-agent") });
  const guestCart = readCookie(req, CART_COOKIE);
  if (guestCart) await mergeGuestCart(result.value.id, guestCart);
  const res = json({ ok: true }, 201);
  setSessionCookie(res, token);
  if (guestCart) res.cookies.set(CART_COOKIE, "", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 0 });
  return res;
}
