import { eq, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { users } from "@/db/schema";
import { isUniqueViolation } from "@/lib/errors";
import { normalizeEmail, normalizeMobile, parseIdentifier } from "./identifiers";
import { hashPassword, verifyDummy, verifyPassword } from "./password";

export const passwordSchema = z.string().min(8, "Password must be at least 8 characters").max(128);

export const registerSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required").max(100),
    email: z.string().trim().optional(),
    mobile: z.string().trim().optional(),
    password: passwordSchema,
  })
  .superRefine((v, ctx) => {
    if (!v.email && !v.mobile) ctx.addIssue({ code: "custom", message: "Enter an email or a mobile number", path: ["email"] });
    if (v.email && !normalizeEmail(v.email)) ctx.addIssue({ code: "custom", message: "Enter a valid email", path: ["email"] });
    if (v.mobile && !normalizeMobile(v.mobile)) ctx.addIssue({ code: "custom", message: "Enter a valid Pakistani mobile number, e.g. 0300 1234567", path: ["mobile"] });
  });

export const loginSchema = z.object({ identifier: z.string().trim().min(1).max(254), password: z.string().min(1).max(128) });

export type RegisterInput = z.infer<typeof registerSchema>;
export type AuthResult<T> = { ok: true; value: T } | { ok: false; status: number; message: string };


export async function registerCustomer(input: RegisterInput): Promise<AuthResult<{ id: string; role: "OWNER" | "STAFF" | "CUSTOMER" }>> {
  const email = input.email ? normalizeEmail(input.email) : null;
  const mobile = input.mobile ? normalizeMobile(input.mobile) : null;

  const existing = await db.query.users.findFirst({
    where: or(email ? eq(users.email, email) : undefined, mobile ? eq(users.mobile, mobile) : undefined),
    columns: { id: true },
  });
  if (existing) return { ok: false, status: 409, message: "An account with this email or mobile already exists" };

  try {
    const [u] = await db
      .insert(users)
      .values({ role: "CUSTOMER", name: input.name, email, mobile, passwordHash: await hashPassword(input.password) })
      .returning({ id: users.id });
    return { ok: true, value: { id: u.id, role: "CUSTOMER" as const } };
  } catch (e) {
    if (isUniqueViolation(e)) return { ok: false, status: 409, message: "An account with this email or mobile already exists" };
    throw e;
  }
}

const INVALID = { ok: false, status: 401, message: "Invalid email/mobile or password" } as const;

export async function authenticate(identifier: string, password: string): Promise<AuthResult<{ id: string; role: "OWNER" | "STAFF" | "CUSTOMER" }>> {
  const parsed = parseIdentifier(identifier);
  const user = parsed
    ? await db.query.users.findFirst({
        where: parsed.kind === "email" ? eq(users.email, parsed.value) : eq(users.mobile, parsed.value),
      })
    : undefined;
  if (!user) {
    await verifyDummy(password);
    return INVALID;
  }
  const good = await verifyPassword(user.passwordHash, password);
  if (!good || user.status !== "ACTIVE") return INVALID;
  return { ok: true, value: { id: user.id, role: user.role } };
}
