import { z } from "zod";
import { adminRoute, parseBody } from "@/lib/admin/route";
import { updateStaff } from "@/lib/admin/staff";
import { staffPatchSchema } from "@/lib/admin/staff-schemas";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

export const PATCH = (req: Request, { params }: { params: Promise<{ id: string }> }) =>
  adminRoute(req, async ({ actor }) => {
    const id = z.string().uuid().safeParse((await params).id);
    if (!id.success) return json({ error: "Not found" }, 404);
    const body = await parseBody(req, staffPatchSchema);
    if (body instanceof Response) return body;
    return json(await updateStaff(id.data, body, actor));
  }, ["OWNER"]);
