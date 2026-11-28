import { z } from "zod";
import { cartRoute } from "@/lib/cart/route";
import { MAX_LINE_QTY } from "@/lib/cart/pricing";
import { addItem, priceCart } from "@/lib/cart/service";
import { json } from "@/lib/http";

// Only the variant and quantity are read. Any price sent by the browser is ignored.
const schema = z.object({ variantId: z.string().uuid(), quantity: z.number().int().min(1).max(MAX_LINE_QTY) });

export const POST = (req: Request) =>
  cartRoute(req, async ({ ensureCart }) => {
    const body = schema.safeParse(await req.json().catch(() => null));
    if (!body.success) return json({ error: "Choose an option and a quantity" }, 400);
    const cartId = await ensureCart();
    await addItem(cartId, body.data.variantId, body.data.quantity);
    return json({ cart: await priceCart(cartId) }, 201);
  });
