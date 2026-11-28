import { adminRoute, parseBody } from "@/lib/admin/route";
import { createStaff, listStaff } from "@/lib/admin/staff";
import { staffCreateSchema } from "@/lib/admin/staff-schemas";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

export const GET = (req: Request) => adminRoute(req, async () => json({ staff: await listStaff() }), ["OWNER"]);

export const POST = (req: Request) =>
  adminRoute(req, async ({ actor }) => {
    const body = await parseBody(req, staffCreateSchema);
    if (body instanceof Response) return body;
    return json(await createStaff(body, actor), 201);
  }, ["OWNER"]);
