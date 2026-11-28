import "./load-env";
import { eq } from "drizzle-orm";
import { db, pool } from "../src/lib/db";
import { users } from "../src/db/schema";
import { hashPassword } from "../src/lib/auth/password";
import { normalizeEmail } from "../src/lib/auth/identifiers";

// Usage: set OWNER_EMAIL, OWNER_PASSWORD (12+ chars) and optionally OWNER_NAME, then `npm run create-owner`.
async function main() {
  const email = normalizeEmail(process.env.OWNER_EMAIL ?? "");
  const password = process.env.OWNER_PASSWORD ?? "";
  if (!email) throw new Error("OWNER_EMAIL is missing or invalid");
  if (password.length < 12) throw new Error("OWNER_PASSWORD must be at least 12 characters");
  const existing = await db.query.users.findFirst({ where: eq(users.email, email) });
  if (existing) throw new Error("A user with this email already exists; nothing changed");
  await db.insert(users).values({ role: "OWNER", name: process.env.OWNER_NAME || "Owner", email, passwordHash: await hashPassword(password) });
  console.log(`Owner account created for ${email}`);
}
main().catch((e) => { console.error(e.message ?? e); process.exitCode = 1; }).finally(() => pool.end());
