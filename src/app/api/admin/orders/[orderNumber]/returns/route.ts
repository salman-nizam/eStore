import { z } from "zod";
import { adminRoute, parseBody } from "@/lib/admin/route";
import { json } from "@/lib/http";
import { requestReturn } from "@/lib/returns/service";

export const dynamic = "force-dynamic";

const schema = z.object({
  items: z.array(z.object({ orderItemId: z.string().uuid(), quantity: z.number().int().min(0).max(1000) })).min(1).max(50),
  reason: z.string().max(30),
  details: z.string().trim().max(500).nullish(),
});

/** Staff start a return on a customer's behalf (for example after a phone call). The return window does not apply. */
export const POST = (req: Request, { params }: { params: Promise<{ orderNumber: string }> }) =>
  adminRoute(req, async ({ actor }) => {
    const body = await parseBody(req, schema);
    if (body instanceof Response) return body;
    const r = await requestReturn((await params).orderNumber, body, { type: "staff", actor }, () => true);
    return json({ id: r.id, number: r.number }, 201);
  }, ["OWNER", "STAFF"], "returns.review");
