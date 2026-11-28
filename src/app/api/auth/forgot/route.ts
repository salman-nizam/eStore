import { captureError, ctxOf } from "@/lib/error-log";
import { z } from "zod";
import { prepareReset } from "@/lib/auth/reset";
import { clientIp, json, sameOrigin } from "@/lib/http";
import { hit } from "@/lib/rate-limit";

const schema = z.object({ identifier: z.string().trim().min(1).max(254) });
const MESSAGE = "If an account with that email exists, we have sent a link to reset the password.";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: "Forbidden" }, 403);
  const body = schema.safeParse(await req.json().catch(() => null));
  if (!body.success) return json({ error: "Enter your email" }, 400);

  const [byIp, byId] = await Promise.all([hit(`forgot:ip:${clientIp(req)}`, 10, 3600), hit(`forgot:id:${body.data.identifier.toLowerCase()}`, 3, 3600)]);
  if (!byIp.allowed || !byId.allowed) return json({ error: "Too many attempts. Try again later." }, 429);

  // Same answer whether or not the account exists. Email is sent after responding.
  const deliver = await prepareReset(body.data.identifier);
  if (deliver) void deliver().catch((e) => captureError(e, { source: "job", route: "password-reset email" }));
  return json({ ok: true, message: MESSAGE });
}
