import nodemailer from "nodemailer";
import { getNotifyConfig, getSecrets } from "./config";
import { EVENTS, type EventKey } from "./events";
import { whatsappParams, type Payload } from "./messages";

export class NotConfigured extends Error {}

const graphBase = () => (process.env.WHATSAPP_API_BASE || "https://graph.facebook.com").replace(/\/+$/, "");

/** Sends one email with the Owner's saved SMTP settings (or the SMTP_* environment variables when none are saved). */
export async function sendConfiguredEmail(mail: { to: string; subject: string; text: string; html?: string }) {
  const [cfg, sec] = await Promise.all([getNotifyConfig(), getSecrets()]);
  let opts: { host: string; port: number; secure: boolean; user?: string; pass?: string; from: string };
  if (cfg.email.enabled && cfg.email.host) {
    const from = cfg.email.fromName ? `"${cfg.email.fromName.replace(/"/g, "")}" <${cfg.email.fromEmail}>` : cfg.email.fromEmail;
    opts = { host: cfg.email.host, port: cfg.email.port, secure: cfg.email.secure || cfg.email.port === 465, user: cfg.email.user || undefined, pass: sec.smtpPass, from };
  } else if (process.env.SMTP_HOST) {
    const port = Number(process.env.SMTP_PORT ?? 587);
    opts = { host: process.env.SMTP_HOST, port, secure: process.env.SMTP_SECURE === "true" || port === 465, user: process.env.SMTP_USER || undefined, pass: process.env.SMTP_PASS, from: process.env.EMAIL_FROM ?? "no-reply@localhost" };
  } else throw new NotConfigured("Email is not set up. Enter your mail server details on the Notifications screen.");
  const transport = nodemailer.createTransport({
    host: opts.host, port: opts.port, secure: opts.secure, auth: opts.user ? { user: opts.user, pass: opts.pass ?? "" } : undefined,
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000,
    tls: process.env.SMTP_INSECURE_TLS === "true" ? { rejectUnauthorized: false } : undefined, // local test servers only
  });
  const info = await transport.sendMail({ from: opts.from, ...mail });
  return { id: String(info.messageId ?? "") };
}

/** Sends one approved WhatsApp template message through the Cloud API. `to` is digits only, with country code. */
export async function sendWhatsAppTemplate(to: string, event: EventKey, payload: Payload, extra: { orderNumber?: string } = {}) {
  const [cfg, sec] = await Promise.all([getNotifyConfig(), getSecrets()]);
  const tpl = cfg.whatsapp.templates[event];
  if (!cfg.whatsapp.enabled || !cfg.whatsapp.phoneNumberId || !sec.waToken) throw new NotConfigured("WhatsApp is not set up. Enter your WhatsApp details on the Notifications screen.");
  if (!tpl?.name) throw new NotConfigured(`No WhatsApp template name is set for "${EVENTS[event].label}".`);
  const components: unknown[] = [{ type: "body", parameters: whatsappParams(event, payload).map((text) => ({ type: "text", text: text.slice(0, 500) })) }];
  if (event === "order.placed" && cfg.whatsapp.confirmButtons && extra.orderNumber) {
    components.push({ type: "button", sub_type: "quick_reply", index: "0", parameters: [{ type: "payload", payload: `CONFIRM:${extra.orderNumber}` }] });
    components.push({ type: "button", sub_type: "quick_reply", index: "1", parameters: [{ type: "payload", payload: `CANCEL:${extra.orderNumber}` }] });
  }
  const res = await fetch(`${graphBase()}/${cfg.whatsapp.apiVersion}/${cfg.whatsapp.phoneNumberId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${sec.waToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to, type: "template", template: { name: tpl.name, language: { code: tpl.language || "en" }, components } }),
    signal: AbortSignal.timeout(15_000),
  });
  const data = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { message?: string; code?: number } };
  if (!res.ok) throw new Error(`WhatsApp refused the message (${res.status}${data.error?.code ? `, code ${data.error.code}` : ""}): ${data.error?.message ?? "no details"}`);
  return { id: data.messages?.[0]?.id ?? "" };
}
