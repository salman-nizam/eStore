import { z } from "zod";
import { adminRoute, parseBody } from "@/lib/admin/route";
import { archiveProduct, getProductForAdmin, updateProduct } from "@/lib/catalog/admin";
import { productInput } from "@/lib/catalog/schemas";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";
type P = { params: Promise<{ id: string }> };
const uuid = z.string().uuid();

export const GET = (req: Request, { params }: P) =>
  adminRoute(req, async () => {
    const id = uuid.safeParse((await params).id);
    if (!id.success) return json({ error: "Not found" }, 404);
    const p = await getProductForAdmin(id.data);
    return p ? json({ product: p }) : json({ error: "Not found" }, 404);
  }, ["OWNER", "STAFF"], "products.view");

export const PUT = (req: Request, { params }: P) =>
  adminRoute(req, async ({ actor }) => {
    const id = uuid.safeParse((await params).id);
    if (!id.success) return json({ error: "Not found" }, 404);
    const body = await parseBody(req, productInput);
    if (body instanceof Response) return body;
    return json(await updateProduct(id.data, body, actor));
  }, ["OWNER", "STAFF"], "products.edit");

/** DELETE archives (hides) the product; order history keeps referencing it. */
export const DELETE = (req: Request, { params }: P) =>
  adminRoute(req, async ({ actor }) => {
    const id = uuid.safeParse((await params).id);
    if (!id.success) return json({ error: "Not found" }, 404);
    await archiveProduct(id.data, actor);
    return json({ ok: true });
  }, ["OWNER", "STAFF"], "products.archive");
