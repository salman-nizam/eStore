import { z } from "zod";
import { getSetting, setSetting } from "@/lib/settings";
import { EVENT_KEYS, type EventKey } from "./events";
import { open, seal, type Sealed } from "./secrets";

const CONFIG_KEY = "notify.config";
const SECRETS_KEY_NAME = "notify.secrets";

export type EventToggle = { email: boolean; whatsapp: boolean };
export type NotifyConfig = {
  email: { enabled: boolean; host: string; port: number; secure: boolean; user: string; fromName: string; fromEmail: string };
  whatsapp: { enabled: boolean; phoneNumberId: string; apiVersion: string; confirmButtons: boolean; templates: Partial<Record<EventKey, { name: string; language: string }>> };
  owner: { alertEmail: string; alertWhatsapp: string };
  events: Record<EventKey, EventToggle>;
};
export type SecretName = "smtpPass" | "waToken" | "waAppSecret" | "waVerifyToken";
export const SECRET_NAMES: SecretName[] = ["smtpPass", "waToken", "waAppSecret", "waVerifyToken"];

export const defaultConfig = (): NotifyConfig => ({
  email: { enabled: false, host: "", port: 587, secure: false, user: "", fromName: "", fromEmail: "" },
  whatsapp: { enabled: false, phoneNumberId: "", apiVersion: "v21.0", confirmButtons: false, templates: {} },
  owner: { alertEmail: "", alertWhatsapp: "" },
  events: Object.fromEntries(EVENT_KEYS.map((k) => [k, { email: true, whatsapp: true }])) as Record<EventKey, EventToggle>,
});

export async function getNotifyConfig(): Promise<NotifyConfig> {
  const d = defaultConfig();
  const s = await getSetting<Partial<NotifyConfig>>(CONFIG_KEY, {});
  return {
    email: { ...d.email, ...(s.email ?? {}) },
    whatsapp: { ...d.whatsapp, ...(s.whatsapp ?? {}), templates: { ...(s.whatsapp?.templates ?? {}) } },
    owner: { ...d.owner, ...(s.owner ?? {}) },
    events: { ...d.events, ...(s.events ?? {}) },
  };
}

export async function getSecrets(): Promise<Partial<Record<SecretName, string>>> {
  return open(await getSetting<Sealed | null>(SECRETS_KEY_NAME, null));
}
/** For the admin screen: which secrets exist, never their values. */
export async function secretsPresent(): Promise<Record<SecretName, boolean>> {
  const s = await getSecrets();
  return Object.fromEntries(SECRET_NAMES.map((n) => [n, Boolean(s[n])])) as Record<SecretName, boolean>;
}

const str = (max: number) => z.string().trim().max(max);
const emailish = z.string().trim().max(254).refine((v) => v === "" || z.string().email().safeParse(v).success, "Enter a valid email");
const phone = z.string().trim().max(20).refine((v) => v === "" || /^(?:\+?92|0)?3\d{9}$/.test(v.replace(/[\s-]/g, "")), "Enter a Pakistani mobile number like 0300 1234567");

export const notifyInputSchema = z.object({
  email: z.object({ enabled: z.boolean(), host: str(200), port: z.number().int().min(1).max(65535), secure: z.boolean(), user: str(200), fromName: str(80), fromEmail: emailish }),
  whatsapp: z.object({
    enabled: z.boolean(), confirmButtons: z.boolean().default(false), phoneNumberId: str(40).refine((v) => v === "" || /^\d{5,30}$/.test(v), "Phone number ID is digits only"), apiVersion: str(10).refine((v) => /^v\d+\.\d+$/.test(v), "Use a version like v21.0"),
    templates: z.record(z.string(), z.object({ name: str(100).refine((v) => v === "" || /^[a-z0-9_]+$/.test(v), "Template names use lowercase letters, digits and underscores"), language: str(10).default("en") })),
  }),
  owner: z.object({ alertEmail: emailish, alertWhatsapp: phone }),
  events: z.record(z.string(), z.object({ email: z.boolean(), whatsapp: z.boolean() })),
  // Blank = keep what is saved. Only values sent here are changed.
  secrets: z.object({ smtpPass: z.string().max(300).optional(), waToken: z.string().max(1000).optional(), waAppSecret: z.string().max(200).optional(), waVerifyToken: z.string().max(100).optional() }).default({}),
}).superRefine((v, ctx) => {
  if (v.email.enabled && !v.email.host) ctx.addIssue({ code: "custom", path: ["email", "host"], message: "Enter the mail server host" });
  if (v.email.enabled && !v.email.fromEmail) ctx.addIssue({ code: "custom", path: ["email", "fromEmail"], message: "Enter the address emails are sent from" });
  if (v.whatsapp.enabled && !v.whatsapp.phoneNumberId) ctx.addIssue({ code: "custom", path: ["whatsapp", "phoneNumberId"], message: "Enter the WhatsApp phone number ID" });
});
export type NotifyInput = z.infer<typeof notifyInputSchema>;

/** Saves settings; secrets are encrypted. Returns the names of secrets that changed (never values). */
export async function saveNotifyConfig(input: NotifyInput): Promise<{ changedSecrets: SecretName[] }> {
  const cfg = await getNotifyConfig();
  const templates: NotifyConfig["whatsapp"]["templates"] = {};
  for (const k of EVENT_KEYS) { const t = input.whatsapp.templates[k]; if (t?.name) templates[k] = { name: t.name, language: t.language || "en" }; }
  const events = { ...cfg.events };
  for (const k of EVENT_KEYS) if (input.events[k]) events[k] = input.events[k];
  await setSetting(CONFIG_KEY, { email: input.email, whatsapp: { ...input.whatsapp, templates }, owner: input.owner, events } satisfies NotifyConfig);
  const current = await getSecrets();
  const changed: SecretName[] = [];
  for (const n of SECRET_NAMES) { const v = input.secrets[n]; if (v && v.trim() && v !== current[n]) { current[n] = v.trim(); changed.push(n); } }
  if (changed.length) await setSetting(SECRETS_KEY_NAME, seal(current as Record<string, string>));
  return { changedSecrets: changed };
}
