import { cartRoute } from "@/lib/cart/route";
import { checkoutSchema } from "@/lib/checkout/schemas";
import { placeOrder } from "@/lib/checkout/service";
import { clientIp, json } from "@/lib/http";
import { hit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** Places an order from the caller's cart. The browser sends details and an idempotency key, never prices. */
export const POST = (req: Request) =>
  cartRoute(req, async ({ cartId, user }) => {
    const rl = await hit(`checkout:${clientIp(req)}`, 20, 3600);
    if (!rl.allowed) return json({ error: "Too many attempts. Please try again later." }, 429);
    const parsed = checkoutSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      const fields = Object.fromEntries(parsed.error.issues.map((i) => [i.path.join("."), i.message]));
      return json({ error: parsed.error.issues[0]?.message ?? "Invalid input", fields }, 400);
    }
    const placed = await placeOrder(parsed.data, { user, cartId });
    return json({ orderNumber: placed.orderNumber, key: parsed.data.idempotencyKey }, placed.created ? 201 : 200);
  });
