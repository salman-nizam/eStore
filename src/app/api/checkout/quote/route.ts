import { cartRoute } from "@/lib/cart/route";
import { priceCart } from "@/lib/cart/service";
import { shippingFor, totalsFor } from "@/lib/checkout/quote";
import { clientIp, json } from "@/lib/http";
import { hit } from "@/lib/rate-limit";
import { resolvePromotion } from "@/lib/promotions/service";
import { getShippingConfig } from "@/lib/store-config";

export const dynamic = "force-dynamic";

/** What the cart would cost with the chosen province and code. Display only: placing the order recalculates everything. */
export const POST = (req: Request) =>
  cartRoute(req, async ({ cartId }) => {
    const rl = await hit(`quote:${clientIp(req)}`, 120, 3600);
    if (!rl.allowed) return json({ error: "Too many attempts. Please try again later." }, 429);
    const body = (await req.json().catch(() => ({}))) as { province?: string; couponCode?: string };
    const cart = await priceCart(cartId);
    const cfg = await getShippingConfig();
    const province = typeof body.province === "string" && body.province ? body.province : null;
    const p = await resolvePromotion(cart.subtotal, shippingFor(cart.subtotal, cfg, province), typeof body.couponCode === "string" ? body.couponCode : "");
    const t = totalsFor(cart.subtotal, cfg, p.discount, province, p.freeShipping);
    return json({ ...t, offer: p.promo ? { name: p.promo.name, code: p.promo.code, auto: p.promo.autoApply } : null, message: p.message });
  });
