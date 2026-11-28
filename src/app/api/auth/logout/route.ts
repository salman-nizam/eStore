import { deleteSession } from "@/lib/auth/sessions";
import { clearSessionCookie, json, sameOrigin, sessionTokenFrom } from "@/lib/http";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: "Forbidden" }, 403);
  await deleteSession(sessionTokenFrom(req));
  const res = json({ ok: true });
  clearSessionCookie(res);
  return res;
}
