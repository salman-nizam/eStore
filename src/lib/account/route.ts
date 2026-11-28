import { captureError, ctxOf } from "@/lib/error-log";
import { requireUser } from "@/lib/auth/guard";
import type { SessionUser } from "@/lib/auth/sessions";
import { ServiceError } from "@/lib/errors";
import { json, sameOrigin } from "@/lib/http";
import type { ZodType } from "zod";

/** Wraps a signed-in-user route: CSRF check on writes, ServiceError -> JSON. */
export async function userRoute(req: Request, handler: (user: SessionUser) => Promise<Response>) {
  if (req.method !== "GET" && !sameOrigin(req)) return json({ error: "Forbidden" }, 403);
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  try {
    return await handler(user);
  } catch (e) {
    if (e instanceof ServiceError) return json({ error: e.message, fields: e.fields }, e.status);
    await captureError(e, ctxOf(req));
    return json({ error: "Server error" }, 500);
  }
}

export async function parseJson<T>(req: Request, schema: ZodType<T>): Promise<T | Response> {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (parsed.success) return parsed.data;
  const fields = Object.fromEntries(parsed.error.issues.map((i) => [i.path.join("."), i.message]));
  return json({ error: parsed.error.issues[0]?.message ?? "Invalid input", fields }, 400);
}
