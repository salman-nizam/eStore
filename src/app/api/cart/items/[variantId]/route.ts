import { z } from "zod";
import { cartRoute } from "@/lib/cart/route";
import { MAX_LINE_QTY } from "@/lib/cart/pricing";
import { priceCart, removeItem, setQuantity } from "@/lib/cart/service";
import { json } from "@/lib/http";

type P = { params: Promise<{ variantId: string }> };
const uuid = z.string().uuid();
const schema = z.object({ quantity: z.number().int().min(1).max(MAX_LINE_QTY) });

export const PATCH = (req: Request, { params }: P) =>
  cartRoute(req, async ({ cartId }) => {
    const id = uuid.safeParse((await params).variantId);
    const body = schema.safeParse(await req.json().catch(() => null));
    if (!id.success || !body.success) return json({ error: "Enter a quantity of 1 or more" }, 400);
    if (!cartId) return json({ error: "Your cart is empty" }, 404);
    await setQuantity(cartId, id.data, body.data.quantity);
    return json({ cart: await priceCart(cartId) });
  });

export const DELETE = (req: Request, { params }: P) =>
  cartRoute(req, async ({ cartId }) => {
    const id = uuid.safeParse((await params).variantId);
    if (!id.success) return json({ error: "Not found" }, 404);
    if (cartId) await removeItem(cartId, id.data);
    return json({ cart: await priceCart(cartId) });
  });
