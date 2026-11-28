"use client";

import { useRouter } from "next/navigation";
import { Field, NoticeBox, SubmitButton, inputCls, useJsonForm } from "./ui";

export default function ContactForm({ email, mobile }: { email: string; mobile: string }) {
  const f = useJsonForm("/api/account/contact", "PUT", "Contact details updated");
  const router = useRouter();
  return (
    <form className="space-y-4" noValidate onSubmit={async (e) => {
      e.preventDefault();
      // Read everything from the event before awaiting: React clears e.currentTarget afterwards.
      const data = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
      const r = await f.send(data);
      if (r.ok) router.refresh();
    }}>
      <NoticeBox n={f.notice} />
      <p className="text-sm text-muted">You sign in with your email or your mobile. Provide at least one <span className="text-danger" aria-hidden="true">*</span>.</p>
      <Field label="Email" required error={f.errors.email}><input name="email" type="email" defaultValue={email} className={inputCls} autoComplete="email" /></Field>
      <Field label="Mobile" required error={f.errors.mobile}><input name="mobile" type="tel" inputMode="tel" defaultValue={mobile} placeholder="0300 1234567" className={inputCls} autoComplete="tel" /></Field>
      <SubmitButton busy={f.busy}>Save contact details</SubmitButton>
    </form>
  );
}
