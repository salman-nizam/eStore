import { and, desc, eq, ne } from "drizzle-orm";
import { createHash } from "crypto";
import { db } from "@/lib/db";
import { addresses, sessions, users } from "@/db/schema";
import { ServiceError, isUniqueViolation } from "@/lib/errors";
import { normalizeEmail, normalizeMobile } from "@/lib/auth/identifiers";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import type { AddressInput } from "./schemas";

export const MAX_ADDRESSES = 10;

async function requirePassword(userId: string, password: string) {
  const [u] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, userId));
  if (!u || !(await verifyPassword(u.hash, password))) throw new ServiceError(400, "Current password is incorrect", { currentPassword: "Incorrect password" });
}

export async function getAccount(userId: string) {
  const [u] = await db.select({ id: users.id, name: users.name, email: users.email, mobile: users.mobile, role: users.role }).from(users).where(eq(users.id, userId));
  return u ?? null;
}

export async function updateName(userId: string, name: string) {
  await db.update(users).set({ name }).where(eq(users.id, userId));
}

/** Note: email/mobile ownership is not verified yet (no SMS/OTP service), so a signed-in session can change them freely. */
export async function updateContact(userId: string, input: { email: string; mobile: string }) {
  const email = input.email ? normalizeEmail(input.email) : null;
  const mobile = input.mobile ? normalizeMobile(input.mobile) : null;
  try {
    await db.update(users).set({ email, mobile }).where(eq(users.id, userId));
  } catch (e) {
    if (isUniqueViolation(e)) throw new ServiceError(409, "That email or mobile is already used by another account");
    throw e;
  }
  return { email, mobile };
}

export async function changePassword(userId: string, current: string, next: string, currentToken: string | undefined) {
  await requirePassword(userId, current);
  const passwordHash = await hashPassword(next);
  await db.transaction(async (tx) => {
    await tx.update(users).set({ passwordHash }).where(eq(users.id, userId));
    // Sign out everywhere else; keep this browser signed in.
    const keep = currentToken ? createHash("sha256").update(currentToken).digest("hex") : "";
    await tx.delete(sessions).where(and(eq(sessions.userId, userId), ne(sessions.id, keep)));
  });
}

// ───────────── Addresses ─────────────

const toRow = (userId: string, a: AddressInput) => ({
  userId, recipientName: a.recipientName, mobile: normalizeMobile(a.mobile)!, province: a.province, city: a.city,
  area: a.area, line1: a.line1, postalCode: a.postalCode,
});

export const listAddresses = (userId: string) =>
  db.select().from(addresses).where(eq(addresses.userId, userId)).orderBy(desc(addresses.isDefault), desc(addresses.createdAt));

export async function createAddress(userId: string, input: AddressInput) {
  return db.transaction(async (tx) => {
    const existing = await tx.select({ id: addresses.id }).from(addresses).where(eq(addresses.userId, userId)).for("update");
    if (existing.length >= MAX_ADDRESSES) throw new ServiceError(409, `You can save up to ${MAX_ADDRESSES} addresses`);
    const makeDefault = input.isDefault || existing.length === 0;
    if (makeDefault) await tx.update(addresses).set({ isDefault: false }).where(eq(addresses.userId, userId));
    const [row] = await tx.insert(addresses).values({ ...toRow(userId, input), isDefault: makeDefault }).returning();
    return row;
  });
}

export async function updateAddress(userId: string, id: string, input: AddressInput) {
  return db.transaction(async (tx) => {
    const [cur] = await tx.select().from(addresses).where(and(eq(addresses.id, id), eq(addresses.userId, userId))).for("update");
    if (!cur) throw new ServiceError(404, "Address not found");
    const makeDefault = input.isDefault || cur.isDefault; // you can't un-default without choosing another
    if (makeDefault && !cur.isDefault) await tx.update(addresses).set({ isDefault: false }).where(eq(addresses.userId, userId));
    const [row] = await tx.update(addresses).set({ ...toRow(userId, input), isDefault: makeDefault }).where(eq(addresses.id, id)).returning();
    return row;
  });
}

export async function deleteAddress(userId: string, id: string) {
  await db.transaction(async (tx) => {
    const [cur] = await tx.select().from(addresses).where(and(eq(addresses.id, id), eq(addresses.userId, userId))).for("update");
    if (!cur) throw new ServiceError(404, "Address not found");
    await tx.delete(addresses).where(eq(addresses.id, id));
    if (cur.isDefault) {
      const [next] = await tx.select({ id: addresses.id }).from(addresses).where(eq(addresses.userId, userId)).orderBy(desc(addresses.createdAt)).limit(1);
      if (next) await tx.update(addresses).set({ isDefault: true }).where(eq(addresses.id, next.id));
    }
  });
}
