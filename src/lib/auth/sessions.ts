import { createHash, randomBytes } from "crypto";
import { and, eq, gt, lt } from "drizzle-orm";
import { db } from "@/lib/db";
import { sessions, users } from "@/db/schema";

export const SESSION_COOKIE = "ls_session";
export const SESSION_DAYS = 14;
const DAY_MS = 86_400_000;

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export type SessionUser = { id: string; name: string; role: "OWNER" | "STAFF" | "CUSTOMER"; email: string | null; mobile: string | null; permissions: string[] };

/** Creates a session and returns the raw token (only the SHA-256 is stored). */
export async function createSession(userId: string, meta: { ip?: string | null; userAgent?: string | null } = {}) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * DAY_MS);
  await db.insert(sessions).values({
    id: hashToken(token),
    userId,
    expiresAt,
    ip: meta.ip ?? null,
    userAgent: meta.userAgent?.slice(0, 300) ?? null,
  });
  return { token, expiresAt };
}

/** Returns the signed-in user, or null for missing/expired sessions and disabled accounts. Extends active sessions. */
export async function validateSession(token: string | undefined | null): Promise<SessionUser | null> {
  if (!token) return null;
  const id = hashToken(token);
  const [row] = await db
    .select({
      expiresAt: sessions.expiresAt,
      id: users.id, name: users.name, role: users.role, email: users.email, mobile: users.mobile, permissions: users.permissions,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.id, id), gt(sessions.expiresAt, new Date()), eq(users.status, "ACTIVE")));
  if (!row) return null;
  // Sliding expiry: refresh once less than half the lifetime is left.
  if (row.expiresAt.getTime() - Date.now() < (SESSION_DAYS * DAY_MS) / 2) {
    await db.update(sessions).set({ expiresAt: new Date(Date.now() + SESSION_DAYS * DAY_MS) }).where(eq(sessions.id, id));
  }
  return { id: row.id, name: row.name, role: row.role, email: row.email, mobile: row.mobile, permissions: row.permissions };
}

export async function deleteSession(token: string | undefined | null) {
  if (!token) return;
  await db.delete(sessions).where(eq(sessions.id, hashToken(token)));
}

export async function deleteAllSessions(userId: string) {
  await db.delete(sessions).where(eq(sessions.userId, userId));
}

export async function purgeExpiredSessions() {
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
}
