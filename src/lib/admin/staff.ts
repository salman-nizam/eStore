import { and, asc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { auditLogs, sessions, users } from "@/db/schema";
import { ServiceError, isUniqueViolation } from "@/lib/errors";
import { normalizeEmail, normalizeMobile } from "@/lib/auth/identifiers";
import { hashPassword } from "@/lib/auth/password";
import { normalizePermissions } from "@/lib/permissions";
import type { Actor } from "@/lib/catalog/admin";

const cols = { id: users.id, name: users.name, email: users.email, mobile: users.mobile, status: users.status, permissions: users.permissions, createdAt: users.createdAt };

export const listStaff = () => db.select(cols).from(users).where(eq(users.role, "STAFF")).orderBy(asc(users.createdAt));

async function audit(actor: Actor, action: string, id: string, before: unknown, after: unknown) {
  await db.insert(auditLogs).values({ actorUserId: actor.id, action, entity: "user", entityId: id, before: before as never, after: after as never, ip: actor.ip ?? null });
}

async function getStaff(id: string) {
  const [u] = await db.select(cols).from(users).where(and(eq(users.id, id), eq(users.role, "STAFF")));
  if (!u) throw new ServiceError(404, "Staff member not found");
  return u;
}

export async function createStaff(input: { name: string; email: string; mobile: string; password: string; permissions: string[] }, actor: Actor) {
  const email = input.email ? normalizeEmail(input.email) : null;
  const mobile = input.mobile ? normalizeMobile(input.mobile) : null;
  if (!email && !mobile) throw new ServiceError(400, "Enter a valid email or mobile number", { email: "Enter an email or a mobile number" });
  const permissions = normalizePermissions(input.permissions);
  try {
    const [u] = await db.insert(users).values({ role: "STAFF", name: input.name, email, mobile, passwordHash: await hashPassword(input.password), permissions }).returning(cols);
    await audit(actor, "staff.create", u.id, null, { name: u.name, email, mobile, permissions });
    return u;
  } catch (e) {
    if (isUniqueViolation(e)) throw new ServiceError(409, "That email or mobile is already used by another account");
    throw e;
  }
}

/** Changes name, permissions and/or status. Disabling signs the person out everywhere straight away. */
export async function updateStaff(id: string, patch: { name?: string; permissions?: string[]; status?: "ACTIVE" | "DISABLED" }, actor: Actor) {
  const before = await getStaff(id);
  const set: Partial<typeof users.$inferInsert> = {};
  if (patch.name !== undefined) set.name = patch.name;
  if (patch.permissions !== undefined) set.permissions = normalizePermissions(patch.permissions);
  if (patch.status !== undefined) set.status = patch.status;
  if (Object.keys(set).length === 0) return before;
  const [after] = await db.transaction(async (tx) => {
    const r = await tx.update(users).set(set).where(eq(users.id, id)).returning(cols);
    if (patch.status === "DISABLED") await tx.delete(sessions).where(eq(sessions.userId, id));
    return r;
  });
  await audit(actor, patch.status && patch.status !== before.status ? `staff.${patch.status === "DISABLED" ? "disable" : "enable"}` : "staff.update", id, { name: before.name, permissions: before.permissions, status: before.status }, { name: after.name, permissions: after.permissions, status: after.status });
  return after;
}

/** The Owner sets a new password; the staff member is signed out everywhere. */
export async function resetStaffPassword(id: string, password: string, actor: Actor) {
  await getStaff(id);
  const passwordHash = await hashPassword(password);
  await db.transaction(async (tx) => {
    await tx.update(users).set({ passwordHash }).where(eq(users.id, id));
    await tx.delete(sessions).where(eq(sessions.userId, id));
  });
  await audit(actor, "staff.password_reset", id, null, null);
}
