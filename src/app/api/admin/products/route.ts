import { adminRoute, parseBody } from "@/lib/admin/route";
import { createProduct, listProductsForAdmin } from "@/lib/catalog/admin";
import { productInput } from "@/lib/catalog/schemas";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

export const GET = (req: Request) => adminRoute(req, async () => json({ products: await listProductsForAdmin() }), ["OWNER", "STAFF"], "products.view");

export const POST = (req: Request) =>
  adminRoute(req, async ({ actor }) => {
    const body = await parseBody(req, productInput);
    if (body instanceof Response) return body;
    return json(await createProduct(body, actor), 201);
  }, ["OWNER", "STAFF"], "products.create");
