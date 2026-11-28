import { validateSession } from "@/lib/auth/sessions";
import { json, sessionTokenFrom } from "@/lib/http";
import { can } from "@/lib/permissions";
import { RECEIPT_DIR, orderOfReceipt } from "@/lib/receipts";
import { readImage } from "@/lib/uploads";

export const dynamic = "force-dynamic";

/** Receipt images are private: staff who can see orders, and the signed-in customer who owns the order. */
export async function GET(req: Request, ctx: { params: Promise<{ name: string }> }) {
  const { name } = await ctx.params;
  const user = await validateSession(sessionTokenFrom(req));
  if (!user) return json({ error: "Not found" }, 404);
  const order = await orderOfReceipt(name);
  const allowed = order && (can(user, "orders.view") || (user.role === "CUSTOMER" && order.userId === user.id));
  if (!allowed) return json({ error: "Not found" }, 404);
  const img = await readImage(name, RECEIPT_DIR);
  if (!img) return json({ error: "Not found" }, 404);
  return new Response(new Uint8Array(img.data), {
    headers: { "Content-Type": img.type, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'", "Content-Disposition": "inline" },
  });
}
