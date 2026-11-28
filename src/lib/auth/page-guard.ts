import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, validateSession } from "./sessions";

/** For server pages: returns the user or redirects. Pass roles to restrict. */
export async function requirePageUser(roles?: ("OWNER" | "STAFF" | "CUSTOMER")[]) {
  const user = await validateSession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!user) redirect("/login");
  if (roles && !roles.includes(user.role)) redirect(user.role === "CUSTOMER" ? "/" : "/admin");
  return user;
}
