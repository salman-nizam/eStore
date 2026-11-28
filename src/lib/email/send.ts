import nodemailer from "nodemailer";
import { getNotifyConfig } from "@/lib/notifications/config";
import { sendConfiguredEmail } from "@/lib/notifications/senders";

export type Mail = { to: string; subject: string; text: string; html?: string };

export const emailConfigured = () => Boolean(process.env.SMTP_HOST);

/**
 * Sends through SMTP when SMTP_HOST is set (SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_SECURE, EMAIL_FROM).
 * Without SMTP, development just prints the email to the server log so flows can be tried;
 * production refuses, so a missing mail setup is loud rather than silent.
 */
export async function sendEmail(mail: Mail): Promise<{ mode: "smtp" | "console" }> {
  const saved = await getNotifyConfig(); // the Owner's screen takes priority over environment variables
  if (saved.email.enabled && saved.email.host) { await sendConfiguredEmail(mail); return { mode: "smtp" }; }
  if (!emailConfigured()) {
    if (process.env.NODE_ENV === "production") throw new Error("Email is not configured: set SMTP_HOST and related variables");
    console.log(`\n[email:dev] To: ${mail.to}\nSubject: ${mail.subject}\n\n${mail.text}\n`);
    return { mode: "console" };
  }
  const port = Number(process.env.SMTP_PORT ?? 587);
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: process.env.SMTP_SECURE === "true" || port === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? "" } : undefined,
    tls: process.env.SMTP_INSECURE_TLS === "true" ? { rejectUnauthorized: false } : undefined, // local test servers only
  });
  await transport.sendMail({ from: process.env.EMAIL_FROM ?? "no-reply@localhost", ...mail });
  return { mode: "smtp" };
}

/** Public base URL used in emailed links. Never derived from the request, which can be spoofed. */
export function appUrl(): string {
  const url = process.env.APP_URL;
  if (url) return url.replace(/\/+$/, "");
  if (process.env.NODE_ENV === "production") throw new Error("APP_URL must be set in production");
  return "http://localhost:3000";
}
