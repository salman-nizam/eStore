import { adminRoute, parseBody } from "@/lib/admin/route";
import { createCategory } from "@/lib/catalog/admin";
import { categoryInput } from "@/lib/catalog/schemas";
import { json } from "@/lib/http";

export const POST = (req: Request) =>
  adminRoute(req, async ({ actor }) => {
    const body = await parseBody(req, categoryInput);
    if (body instanceof Response) return body;
    return json(await createCategory(body, actor), 201);
  }, ["OWNER"]);
