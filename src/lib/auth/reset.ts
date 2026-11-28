import { createHash, randomBytes } from "crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { passwordResetTokens, sessions, users } from "@/db/schema";
import { appUrl, sendEmail } from "@/lib/email/send";
import { getSetting } from "@/lib/settings";
import { hashPassword } from "./password";
import { normalizeEmail } from "./identifiers";

const TOKEN_MINUTES = 60;
const sha = (t: string) => createHash("sha256").update(t).digest("hex");

/**
 * Creates a reset token for an active account found by email. Returns a function that delivers the email
 * (so callers can answer the request without waiting on SMTP), or null when nothing should be sent.
 * Mobile-only accounts have no email to send to, so they get null too.
 */
export async function prepareReset(identifier: string): Promise<(() => Promise<void>) | null> {
  if (!identifier.includes("@")) return null;
  const email = normalizeEmail(identifier);
  if (!email) return null;
  const [user] = await db.select().from(users).where(and(eq(users.email, email), eq(users.status, "ACTIVE")));
  if (!user) return null;

  const token = randomBytes(32).toString("base64url");
  await db.transaction(async (tx) => {
    await tx.update(passwordResetTokens).set({ usedAt: new Date() }).where(and(eq(passwordResetTokens.userId, user.id), isNull(passwordResetTokens.usedAt)));
    await tx.insert(passwordResetTokens).values({ userId: user.id, tokenHash: sha(token), expiresAt: new Date(Date.now() + TOKEN_MINUTES * 60_000) });
  });

  return async () => {
    const store = await getSetting("store.name", "Lighting Store");
    const link = `${appUrl()}/reset-password?token=${token}`;
    await sendEmail({
      to: email,
      subject: `Reset your ${store} password`,
      text: `Hello ${user.name},\n\nUse this link to choose a new password (valid for ${TOKEN_MINUTES} minutes):\n${link}\n\nIf you did not ask for this, you can ignore this email; your password stays the same.\n\n${store}`,
      html: `<p>Hello ${escapeHtml(user.name)},</p><p><a href="${link}">Choose a new password</a> (valid for ${TOKEN_MINUTES} minutes).</p><p>If you did not ask for this, you can ignore this email; your password stays the same.</p><p>${escapeHtml(store)}</p>`,
    });
  };
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Sets a new password if the token is valid, unused and unexpired; signs the user out everywhere. */
export async function consumeReset(token: string, newPassword: string): Promise<boolean> {
  const passwordHash = await hashPassword(newPassword);
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(passwordResetTokens)
      .where(and(eq(passwordResetTokens.tokenHash, sha(token)), isNull(passwordResetTokens.usedAt), gt(passwordResetTokens.expiresAt, new Date())))
      .for("update");
    if (!row) return false;
    await tx.update(passwordResetTokens).set({ usedAt: new Date() }).where(eq(passwordResetTokens.id, row.id));
    await tx.update(users).set({ passwordHash }).where(eq(users.id, row.userId));
    await tx.delete(sessions).where(eq(sessions.userId, row.userId));
    return true;
  });
}
