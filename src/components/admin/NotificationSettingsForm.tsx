"use client";

import { useState } from "react";
import { EVENT_KEYS, EVENTS, type EventKey } from "@/lib/notifications/events";
import type { NotifyConfig, SecretName } from "@/lib/notifications/config";

type Initial = { config: NotifyConfig; secrets: Record<SecretName, boolean>; webhookUrl: string };
const input = "min-h-11 w-full rounded-lg border border-line px-3";

function Field({ id, label, help, error, children }: { id: string; label: string; help?: string; error?: string; children: React.ReactNode }) {
  return (<div><label htmlFor={id} className="mb-1 block text-sm font-medium">{label}</label>{children}{help && <p className="mt-1 text-sm text-muted">{help}</p>}{error && <p className="mt-1 text-sm text-danger">{error}</p>}</div>);
}
const Switch = ({ id, label, checked, onChange }: { id: string; label: string; checked: boolean; onChange: (v: boolean) => void }) => (
  <label htmlFor={id} className="flex min-h-11 items-center gap-3"><input id={id} type="checkbox" className="size-5" checked={checked} onChange={(e) => onChange(e.target.checked)} /> {label}</label>
);

export default function NotificationSettingsForm({ initial }: { initial: Initial }) {
  const [cfg, setCfg] = useState(initial.config);
  const [saved, setSaved] = useState(initial.secrets);
  const [sec, setSec] = useState<Record<SecretName, string>>({ smtpPass: "", waToken: "", waAppSecret: "", waVerifyToken: "" });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [test, setTest] = useState({ email: "", whatsapp: "", event: "order.confirmed" as EventKey });
  const [testMsg, setTestMsg] = useState<Record<string, { ok: boolean; text: string }>>({});

  const em = (k: keyof NotifyConfig["email"], v: string | number | boolean) => setCfg({ ...cfg, email: { ...cfg.email, [k]: v } });
  const wa = (k: "enabled" | "phoneNumberId" | "apiVersion" | "confirmButtons", v: string | boolean) => setCfg({ ...cfg, whatsapp: { ...cfg.whatsapp, [k]: v } });
  const tpl = (e: EventKey, k: "name" | "language", v: string) => setCfg({ ...cfg, whatsapp: { ...cfg.whatsapp, templates: { ...cfg.whatsapp.templates, [e]: { name: cfg.whatsapp.templates[e]?.name ?? "", language: cfg.whatsapp.templates[e]?.language ?? "en", [k]: v } } } });
  const ev = (e: EventKey, ch: "email" | "whatsapp", v: boolean) => setCfg({ ...cfg, events: { ...cfg.events, [e]: { ...cfg.events[e], [ch]: v } } });

  async function save() {
    setBusy(true); setMsg(null); setErrs({});
    const secrets = Object.fromEntries(Object.entries(sec).filter(([, v]) => v.trim()));
    const res = await fetch("/api/admin/notifications", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...cfg, secrets }) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.ok) { setCfg(data.config); setSaved(data.secrets); setSec({ smtpPass: "", waToken: "", waAppSecret: "", waVerifyToken: "" }); setMsg({ ok: true, text: "Saved. Use the test buttons to check that messages really arrive." }); }
    else { setErrs(data.fields ?? {}); setMsg({ ok: false, text: data.error ?? "Could not save" }); }
  }
  async function sendTest(channel: "email" | "whatsapp") {
    setTestMsg((m) => ({ ...m, [channel]: { ok: true, text: "Sending…" } }));
    const res = await fetch("/api/admin/notifications/test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ channel, to: test[channel], event: test.event }) });
    const d = await res.json().catch(() => ({}));
    setTestMsg((m) => ({ ...m, [channel]: { ok: Boolean(d.ok), text: d.message ?? d.error ?? "Failed" } }));
  }
  const secretInput = (name: SecretName, id: string, label: string, help?: string) => (
    <Field id={id} label={label} help={help}>
      <input id={id} type="password" autoComplete="new-password" className={input} placeholder={saved[name] ? "Saved. Type to replace." : "Not set"} value={sec[name]} onChange={(e) => setSec({ ...sec, [name]: e.target.value })} />
    </Field>
  );
  const note = (k: string) => testMsg[k] && <p role="status" className={`text-sm ${testMsg[k].ok ? "text-success" : "text-danger"}`}>{testMsg[k].text}</p>;

  return (
    <div className="space-y-6">
      {msg && <p role="alert" className={`rounded-lg border bg-white p-3 ${msg.ok ? "border-success text-success" : "border-danger text-danger"}`}>{msg.text}</p>}

      <section className="space-y-3 rounded-xl border border-line bg-white p-4">
        <h2 className="text-lg font-bold">Email</h2>
        <p className="text-sm text-muted">Use the SMTP details from your email provider (for example your hosting mail, Brevo, Zoho or Gmail with an app password).</p>
        <Switch id="em-on" label="Send emails" checked={cfg.email.enabled} onChange={(v) => em("enabled", v)} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="em-host" label="Mail server (host)" error={errs["email.host"]}><input id="em-host" className={input} value={cfg.email.host} onChange={(e) => em("host", e.target.value)} placeholder="smtp.example.com" /></Field>
          <Field id="em-port" label="Port" help="587 for STARTTLS, 465 for SSL."><input id="em-port" inputMode="numeric" className={input} value={cfg.email.port} onChange={(e) => em("port", Number(e.target.value) || 0)} /></Field>
          <Field id="em-user" label="Username"><input id="em-user" autoComplete="off" className={input} value={cfg.email.user} onChange={(e) => em("user", e.target.value)} /></Field>
          {secretInput("smtpPass", "em-pass", "Password")}
          <Field id="em-fn" label="Sender name"><input id="em-fn" className={input} value={cfg.email.fromName} onChange={(e) => em("fromName", e.target.value)} placeholder="Your store name" /></Field>
          <Field id="em-fe" label="Sender email address" error={errs["email.fromEmail"]}><input id="em-fe" type="email" className={input} value={cfg.email.fromEmail} onChange={(e) => em("fromEmail", e.target.value)} placeholder="orders@yourstore.pk" /></Field>
        </div>
        <Switch id="em-sec" label="Connect with SSL from the start (tick for port 465)" checked={cfg.email.secure} onChange={(v) => em("secure", v)} />
        <div className="flex flex-wrap items-end gap-2 border-t border-line pt-3">
          <div className="min-w-60 flex-1"><Field id="t-em" label="Send a test email to"><input id="t-em" type="email" className={input} value={test.email} onChange={(e) => setTest({ ...test, email: e.target.value })} placeholder="you@example.com" /></Field></div>
          <button type="button" onClick={() => sendTest("email")} disabled={!test.email} className="min-h-11 rounded-lg border border-navy px-4 font-semibold disabled:opacity-50">Send test email</button>
        </div>
        <p className="text-sm text-muted">Save first, then test. The test uses the saved settings.</p>
        {note("email")}
      </section>

      <section className="space-y-3 rounded-xl border border-line bg-white p-4">
        <h2 className="text-lg font-bold">WhatsApp (Meta Cloud API)</h2>
        <p className="text-sm text-muted">You need a Meta developer app with the WhatsApp product, a phone number, a permanent access token, and approved message templates. WhatsApp only allows business-started messages through approved templates.</p>
        <Switch id="wa-on" label="Send WhatsApp messages" checked={cfg.whatsapp.enabled} onChange={(v) => wa("enabled", v)} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="wa-id" label="Phone number ID" error={errs["whatsapp.phoneNumberId"]}><input id="wa-id" inputMode="numeric" className={input} value={cfg.whatsapp.phoneNumberId} onChange={(e) => wa("phoneNumberId", e.target.value)} /></Field>
          <Field id="wa-ver" label="API version" error={errs["whatsapp.apiVersion"]}><input id="wa-ver" className={input} value={cfg.whatsapp.apiVersion} onChange={(e) => wa("apiVersion", e.target.value)} /></Field>
          {secretInput("waToken", "wa-token", "Access token")}
          {secretInput("waAppSecret", "wa-secret", "App secret", "Used to check that replies really come from WhatsApp.")}
          {secretInput("waVerifyToken", "wa-verify", "Webhook verify token", "Any private word you choose. Paste the same word into Meta.")}
        </div>
        <div className="rounded-lg bg-surface p-3 text-sm">
          <p><b>Webhook address for Meta:</b> <code className="break-all">{initial.webhookUrl}</code></p>
          <p className="text-muted">Needed only for delivery failures and customer Confirm or Cancel replies. It must be a public https address, so it works once the store is online.</p>
        </div>
        <Switch id="wa-btn" label="My “Order received” template has Confirm and Cancel quick-reply buttons" checked={cfg.whatsapp.confirmButtons} onChange={(v) => wa("confirmButtons", v)} />
        <div className="flex flex-wrap items-end gap-2 border-t border-line pt-3">
          <div className="min-w-48 flex-1"><Field id="t-wa" label="Send a test WhatsApp to"><input id="t-wa" type="tel" className={input} value={test.whatsapp} onChange={(e) => setTest({ ...test, whatsapp: e.target.value })} placeholder="0300 1234567" /></Field></div>
          <div className="min-w-48"><Field id="t-ev" label="Using the template for"><select id="t-ev" className={input} value={test.event} onChange={(e) => setTest({ ...test, event: e.target.value as EventKey })}>{EVENT_KEYS.map((k) => <option key={k} value={k}>{EVENTS[k].label}</option>)}</select></Field></div>
          <button type="button" onClick={() => sendTest("whatsapp")} disabled={!test.whatsapp} className="min-h-11 rounded-lg border border-navy px-4 font-semibold disabled:opacity-50">Send test WhatsApp</button>
        </div>
        {note("whatsapp")}
      </section>

      <section className="space-y-3 rounded-xl border border-line bg-white p-4">
        <h2 className="text-lg font-bold">Alerts to you</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="ow-em" label="Your email for alerts" error={errs["owner.alertEmail"]} help="New orders and return requests."><input id="ow-em" type="email" className={input} value={cfg.owner.alertEmail} onChange={(e) => setCfg({ ...cfg, owner: { ...cfg.owner, alertEmail: e.target.value } })} /></Field>
          <Field id="ow-wa" label="Your WhatsApp number for alerts" error={errs["owner.alertWhatsapp"]}><input id="ow-wa" type="tel" className={input} value={cfg.owner.alertWhatsapp} onChange={(e) => setCfg({ ...cfg, owner: { ...cfg.owner, alertWhatsapp: e.target.value } })} /></Field>
        </div>
      </section>

      <section className="space-y-3 rounded-xl border border-line bg-white p-4">
        <h2 className="text-lg font-bold">Which messages are sent</h2>
        <p className="text-sm text-muted">Customers only get email if they gave an address, and WhatsApp only if they ticked the WhatsApp box at checkout. A WhatsApp message needs its template name below; the placeholders listed must match your template in order.</p>
        <div className="space-y-4">
          {EVENT_KEYS.map((k) => (
            <div key={k} className="rounded-lg border border-line p-3">
              <p className="font-semibold">{EVENTS[k].label}</p>
              <div className="flex flex-wrap gap-x-6">
                <Switch id={`e-${k}-em`} label="Email" checked={cfg.events[k].email} onChange={(v) => ev(k, "email", v)} />
                <Switch id={`e-${k}-wa`} label="WhatsApp" checked={cfg.events[k].whatsapp} onChange={(v) => ev(k, "whatsapp", v)} />
              </div>
              <div className="grid gap-2 sm:grid-cols-[1fr_6rem]">
                <Field id={`t-${k}-n`} label="WhatsApp template name" error={errs[`whatsapp.templates.${k}.name`]}><input id={`t-${k}-n`} className={input} value={cfg.whatsapp.templates[k]?.name ?? ""} onChange={(e) => tpl(k, "name", e.target.value)} placeholder="e.g. order_confirmed" /></Field>
                <Field id={`t-${k}-l`} label="Language"><input id={`t-${k}-l`} className={input} value={cfg.whatsapp.templates[k]?.language ?? "en"} onChange={(e) => tpl(k, "language", e.target.value)} /></Field>
              </div>
              <p className="text-sm text-muted">Placeholders: {EVENTS[k].params.map((p, i) => `{{${i + 1}}} ${p}`).join(" · ")}</p>
            </div>
          ))}
        </div>
      </section>

      <div className="flex flex-wrap gap-3">
        <button onClick={save} disabled={busy} className="min-h-11 rounded-lg bg-amber px-5 font-semibold text-navy disabled:opacity-60">{busy ? "Saving…" : "Save"}</button>
        <a href="/admin/notifications/log" className="inline-flex min-h-11 items-center rounded-lg border border-navy px-5 font-semibold">View notification log</a>
      </div>
    </div>
  );
}
