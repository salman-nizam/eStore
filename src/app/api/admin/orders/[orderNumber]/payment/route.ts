import { z } from "zod";
import { adminRoute, parseBody } from "@/lib/admin/route";
import { json } from "@/lib/http";
import { reviewBankPayment } from "@/lib/orders/processing";

export const dynamic = "force-dynamic";

const schema = z.object({ approve: z.boolean(), bankReference: z.string().trim().max(100).nullish(), note: z.string().trim().max(300).nullish(), receipt: z.string().max(60).nullish() });

export const POST = (req: Request, { params }: { params: Promise<{ orderNumber: string }> }) =>
  adminRoute(req, async ({ actor }) => {
    const body = await parseBody(req, schema);
    if (body instanceof Response) return body;
    await reviewBankPayment((await params).orderNumber, body, actor);
    return json({ ok: true });
  }, ["OWNER", "STAFF"], "payments.verify");
