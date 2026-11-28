import { userRoute, parseJson } from "@/lib/account/route";
import { passwordChangeSchema } from "@/lib/account/schemas";
import { changePassword } from "@/lib/account/service";
import { json, sessionTokenFrom } from "@/lib/http";
import { hit } from "@/lib/rate-limit";

export const PUT = (req: Request) =>
  userRoute(req, async (u) => {
    const rl = await hit(`reauth:${u.id}`, 5, 900);
    if (!rl.allowed) return json({ error: "Too many attempts. Try again later." }, 429, { "Retry-After": String(rl.retryAfterSeconds) });
    const body = await parseJson(req, passwordChangeSchema);
    if (body instanceof Response) return body;
    await changePassword(u.id, body.currentPassword, body.newPassword, sessionTokenFrom(req));
    return json({ ok: true });
  });
