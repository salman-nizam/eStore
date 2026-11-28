import { json, sessionTokenFrom } from "@/lib/http";
import { SessionUser, validateSession } from "./sessions";

type Role = SessionUser["role"];

/** For route handlers: returns the user, or a 401/403 Response to return as-is. */
export async function requireUser(req: Request, roles?: Role[]): Promise<SessionUser | Response> {
  const user = await validateSession(sessionTokenFrom(req));
  if (!user) return json({ error: "Not signed in" }, 401);
  if (roles && !roles.includes(user.role)) return json({ error: "Not allowed" }, 403);
  return user;
}
