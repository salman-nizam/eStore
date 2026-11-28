import { z } from "zod";
import { adminRoute, parseBody } from "@/lib/admin/route";
import { adjustStock } from "@/lib/catalog/admin";
import { stockAdjustInput } from "@/lib/catalog/schemas";
import { json } from "@/lib/http";

export const POST = (req: Request, { params }: { params: Promise<{ id: string }> }) =>
  adminRoute(req, async ({ actor }) => {
    const id = z.string().uuid().safeParse((await params).id);
    if (!id.success) return json({ error: "Not found" }, 404);
    const body = await parseBody(req, stockAdjustInput);
    if (body instanceof Response) return body;
    return json(await adjustStock(id.data, body.delta, body.reason, body.note, actor));
  }, ["OWNER", "STAFF"], "stock.adjust");
