import { z } from "zod";
import { json } from "@/lib/http";
import { removeFromWishlist } from "@/lib/wishlist/service";
import { wishlistRoute } from "@/lib/wishlist/route";

export const DELETE = (req: Request, { params }: { params: Promise<{ productId: string }> }) =>
  wishlistRoute(req, async (u) => {
    const id = z.string().uuid().safeParse((await params).productId);
    if (!id.success) return json({ error: "Not found" }, 404);
    await removeFromWishlist(u.id, id.data);
    return json({ ok: true });
  });
