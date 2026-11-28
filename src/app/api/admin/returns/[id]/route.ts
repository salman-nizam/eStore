import { z } from "zod";
import { adminRoute, parseBody } from "@/lib/admin/route";
import { json } from "@/lib/http";
import { can } from "@/lib/permissions";
import { actOnReturn, type ReturnAction } from "@/lib/returns/service";

export const dynamic = "force-dynamic";

const note = z.string().trim().max(300).nullish();
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve"), note }),
  z.object({ action: z.literal("reject"), note }),
  z.object({ action: z.literal("receive"), restock: z.boolean(), note }),
  z.object({ action: z.literal("close"), note }),
  z.object({ action: z.literal("refund"), amount: z.number({ message: "Enter the refund amount" }).int("Whole rupees only").min(0), method: z.string().trim().max(60), reference: z.string().trim().max(100).nullish(), receipt: z.string().max(60).nullish(), note }),
]);

export const POST = (req: Request, { params }: { params: Promise<{ id: string }> }) =>
  adminRoute(req, async ({ user, actor }) => {
    const id = z.string().uuid().safeParse((await params).id);
    if (!id.success) return json({ error: "Not found" }, 404);
    const body = await parseBody(req, schema);
    if (body instanceof Response) return body;
    if (!can(user, body.action === "refund" ? "refunds.record" : "returns.review")) return json({ error: "You do not have permission to do this" }, 403);
    await actOnReturn(id.data, body as ReturnAction, actor);
    return json({ ok: true });
  }, ["OWNER", "STAFF"], "orders.view");
