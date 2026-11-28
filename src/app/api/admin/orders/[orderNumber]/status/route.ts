import { z } from "zod";
import { adminRoute, parseBody } from "@/lib/admin/route";
import { json } from "@/lib/http";
import { transitionOrder } from "@/lib/orders/processing";
import { permissionFor } from "@/lib/orders/transitions";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

const schema = z.object({
  to: z.enum(["CONFIRMED", "PROCESSING", "PACKED", "SHIPPED", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED", "RETURNED", "REFUNDED"]),
  note: z.string().trim().max(300).nullish(),
  courier: z.string().trim().max(80).nullish(),
  trackingNumber: z.string().trim().max(80).nullish(),
  restock: z.boolean().optional(),
});

export const POST = (req: Request, { params }: { params: Promise<{ orderNumber: string }> }) =>
  adminRoute(req, async ({ user, actor }) => {
    const body = await parseBody(req, schema);
    if (body instanceof Response) return body;
    if (!can(user, permissionFor(body.to))) return json({ error: "You do not have permission to do this" }, 403);
    await transitionOrder((await params).orderNumber, body, actor);
    return json({ ok: true });
  }, ["OWNER", "STAFF"], "orders.view");
