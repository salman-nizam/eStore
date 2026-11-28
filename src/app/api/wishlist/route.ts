import { z } from "zod";
import { json } from "@/lib/http";
import { addToWishlist, wishlistProductIds } from "@/lib/wishlist/service";
import { wishlistRoute } from "@/lib/wishlist/route";

export const dynamic = "force-dynamic";

export const GET = (req: Request) => wishlistRoute(req, async (u) => json({ productIds: await wishlistProductIds(u.id) }));

export const POST = (req: Request) =>
  wishlistRoute(req, async (u) => {
    const body = z.object({ productId: z.string().uuid() }).safeParse(await req.json().catch(() => null));
    if (!body.success) return json({ error: "Invalid product" }, 400);
    await addToWishlist(u.id, body.data.productId);
    return json({ ok: true }, 201);
  });
