import { z } from "zod";
import { adminRoute, parseBody } from "@/lib/admin/route";
import { updateCategory } from "@/lib/catalog/admin";
import { categoryInput } from "@/lib/catalog/schemas";
import { json } from "@/lib/http";

export const PUT = (req: Request, { params }: { params: Promise<{ id: string }> }) =>
  adminRoute(req, async ({ actor }) => {
    const id = z.string().uuid().safeParse((await params).id);
    if (!id.success) return json({ error: "Not found" }, 404);
    const body = await parseBody(req, categoryInput);
    if (body instanceof Response) return body;
    return json(await updateCategory(id.data, body, actor));
  }, ["OWNER"]);
