import { captureError, ctxOf } from "@/lib/error-log";
import { requireUser } from "@/lib/auth/guard";
import type { SessionUser } from "@/lib/auth/sessions";
import { ServiceError } from "@/lib/errors";
import { clientIp, json, sameOrigin } from "@/lib/http";
import type { Actor } from "@/lib/catalog/admin";
import { canAny, type Permission } from "@/lib/permissions";
import type { ZodType } from "zod";

type Ctx = { user: SessionUser; actor: Actor; req: Request };

/** Wraps an admin route: Owner/Staff by default (pass roles to narrow), CSRF check on writes, ServiceError -> JSON. */
type Role = SessionUser["role"];

export async function adminRoute(req: Request, handler: (c: Ctx) => Promise<Response>, roles: Role[] = ["OWNER", "STAFF"], needs?: Permission | Permission[]) {
  if (req.method !== "GET" && !sameOrigin(req)) return json({ error: "Forbidden" }, 403);
  const user = await requireUser(req, roles);
  if (user instanceof Response) return user;
  if (needs && !canAny(user, Array.isArray(needs) ? needs : [needs])) return json({ error: "You do not have permission to do this" }, 403);
  try {
    return await handler({ user, actor: { id: user.id, ip: clientIp(req) }, req });
  } catch (e) {
    if (e instanceof ServiceError) return json({ error: e.message, fields: e.fields }, e.status);
    await captureError(e, ctxOf(req));
    return json({ error: "Server error" }, 500);
  }
}

export async function parseBody<T>(req: Request, schema: ZodType<T>): Promise<T | Response> {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (parsed.success) return parsed.data;
  const fields = Object.fromEntries(parsed.error.issues.map((i) => [i.path.join("."), i.message]));
  return json({ error: parsed.error.issues[0]?.message ?? "Invalid input", fields }, 400);
}
