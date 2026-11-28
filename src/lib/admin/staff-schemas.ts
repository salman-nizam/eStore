import { z } from "zod";
import { normalizeEmail, normalizeMobile } from "@/lib/auth/identifiers";

const staffPassword = z.string().min(12, "Use at least 12 characters for staff passwords").max(128);
const perms = z.array(z.string().max(40)).max(30);

export const staffCreateSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required").max(100),
    email: z.string().trim().max(254).default(""),
    mobile: z.string().trim().max(30).default(""),
    password: staffPassword,
    permissions: perms.default([]),
  })
  .superRefine((v, ctx) => {
    if (!v.email && !v.mobile) ctx.addIssue({ code: "custom", path: ["email"], message: "Enter an email or a mobile number" });
    if (v.email && !normalizeEmail(v.email)) ctx.addIssue({ code: "custom", path: ["email"], message: "Enter a valid email" });
    if (v.mobile && !normalizeMobile(v.mobile)) ctx.addIssue({ code: "custom", path: ["mobile"], message: "Enter a valid Pakistani mobile number" });
  });

export const staffPatchSchema = z.object({ name: z.string().trim().min(1).max(100).optional(), permissions: perms.optional(), status: z.enum(["ACTIVE", "DISABLED"]).optional() }).strict();
export const staffPasswordSchema = z.object({ password: staffPassword });
