import { z } from "zod";
import { consumeReset } from "@/lib/auth/reset";
import { passwordSchema } from "@/lib/auth/service";
import { clientIp, json, sameOrigin } from "@/lib/http";
import { hit } from "@/lib/rate-limit";

const schema = z.object({ token: z.string().min(20).max(200), password: passwordSchema });

export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: "Forbidden" }, 403);
  const rl = await hit(`reset:ip:${clientIp(req)}`, 20, 3600);
  if (!rl.allowed) return json({ error: "Too many attempts. Try again later." }, 429);
  const body = schema.safeParse(await req.json().catch(() => null));
  if (!body.success) return json({ error: body.error.issues[0]?.message ?? "Invalid request", fields: Object.fromEntries(body.error.issues.map((i) => [String(i.path[0]), i.message])) }, 400);
  if (!(await consumeReset(body.data.token, body.data.password))) return json({ error: "This reset link is invalid or has expired. Request a new one." }, 400);
  return json({ ok: true });
}
