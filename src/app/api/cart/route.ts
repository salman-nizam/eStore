import { cartRoute } from "@/lib/cart/route";
import { priceCart } from "@/lib/cart/service";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

export const GET = (req: Request) => cartRoute(req, async ({ cartId }) => json({ cart: await priceCart(cartId) }));
