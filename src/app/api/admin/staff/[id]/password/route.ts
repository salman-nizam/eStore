import { z } from "zod";
import { adminRoute, parseBody } from "@/lib/admin/route";
import { resetStaffPassword } from "@/lib/admin/staff";
import { staffPasswordSchema } from "@/lib/admin/staff-schemas";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

export const POST = (req: Request, { params }: { params: Promise<{ id: string }> }) =>
  adminRoute(req, async ({ actor }) => {
    const id = z.string().uuid().safeParse((await params).id);
    if (!id.success) return json({ error: "Not found" }, 404);
    const body = await parseBody(req, staffPasswordSchema);
    if (body instanceof Response) return body;
    await resetStaffPassword(id.data, body.password, actor);
    return json({ ok: true });
  }, ["OWNER"]);
