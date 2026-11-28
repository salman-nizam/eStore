import { adminRoute, parseBody } from "@/lib/admin/route";
import { json } from "@/lib/http";
import { createPromotion, listPromotions } from "@/lib/promotions/service";
import { promoSchema } from "@/lib/promotions/schemas";

export const dynamic = "force-dynamic";
export const GET = (req: Request) => adminRoute(req, async () => json({ promotions: await listPromotions() }), ["OWNER"]);
export const POST = (req: Request) => adminRoute(req, async ({ actor }) => {
  const b = await parseBody(req, promoSchema);
  if (b instanceof Response) return b;
  return json({ promotion: await createPromotion(b, actor) }, 201);
}, ["OWNER"]);
