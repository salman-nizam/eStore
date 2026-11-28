import { log } from "@/lib/log";
import { createSession } from "@/lib/auth/sessions";
import { authenticate, loginSchema } from "@/lib/auth/service";
import { clientIp, json, readCookie, sameOrigin, setSessionCookie } from "@/lib/http";
import { CART_COOKIE, mergeGuestCart } from "@/lib/cart/service";
import { hit } from "@/lib/rate-limit";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: "Forbidden" }, 403);
  const body = loginSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return json({ error: "Enter your email or mobile and password" }, 400);

  const ip = clientIp(req);
  const id = body.data.identifier.toLowerCase();
  const [byIp, byAccount] = await Promise.all([hit(`login:ip:${ip}`, 30, 900), hit(`login:id:${id}`, 8, 900)]);
  const limited = !byIp.allowed ? byIp : !byAccount.allowed ? byAccount : null;
  if (limited) log.warn("login_rate_limited", { ip });
  if (limited) return json({ error: "Too many attempts. Try again later." }, 429, { "Retry-After": String(limited.retryAfterSeconds) });

  const result = await authenticate(body.data.identifier, body.data.password);
  if (!result.ok) log.warn("login_failed", { ip, status: result.status });
  if (!result.ok) return json({ error: result.message }, result.status);

  log.info("login", { user: result.value.id, role: result.value.role });
  const { token } = await createSession(result.value.id, { ip, userAgent: req.headers.get("user-agent") });
  const guestCart = readCookie(req, CART_COOKIE);
  if (guestCart) await mergeGuestCart(result.value.id, guestCart);
  const res = json({ ok: true, next: result.value.role === "CUSTOMER" ? "/" : "/admin" });
  setSessionCookie(res, token);
  if (guestCart) res.cookies.set(CART_COOKIE, "", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 0 });
  return res;
}
