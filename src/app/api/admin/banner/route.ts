import { adminRoute, parseBody } from "@/lib/admin/route";
import { json } from "@/lib/http";
import { getBanner, saveBanner } from "@/lib/promotions/service";
import { bannerSchema } from "@/lib/promotions/schemas";

export const dynamic = "force-dynamic";
export const GET = (req: Request) => adminRoute(req, async () => json(await getBanner()), ["OWNER"]);
export const PUT = (req: Request) => adminRoute(req, async ({ actor }) => {
  const b = await parseBody(req, bannerSchema);
  if (b instanceof Response) return b;
  await saveBanner(b, actor);
  return json(await getBanner());
}, ["OWNER"]);
