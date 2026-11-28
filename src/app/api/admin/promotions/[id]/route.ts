import { adminRoute, parseBody } from "@/lib/admin/route";
import { json } from "@/lib/http";
import { updatePromotion } from "@/lib/promotions/service";
import { promoSchema } from "@/lib/promotions/schemas";

export const dynamic = "force-dynamic";
export const PUT = (req: Request, ctx: { params: Promise<{ id: string }> }) => adminRoute(req, async ({ actor }) => {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "Offer not found" }, 404);
  const b = await parseBody(req, promoSchema);
  if (b instanceof Response) return b;
  return json({ promotion: await updatePromotion(id, b, actor) });
}, ["OWNER"]);
