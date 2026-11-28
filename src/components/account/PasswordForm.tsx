"use client";

import { Field, NoticeBox, RequiredNote, SubmitButton, inputCls, useJsonForm } from "./ui";

export default function PasswordForm() {
  const f = useJsonForm("/api/account/password", "PUT", "Password changed. Other devices have been signed out.");
  return (
    <form className="space-y-4" noValidate onSubmit={async (e) => {
      e.preventDefault();
      const form = e.currentTarget as HTMLFormElement; // capture before awaiting
      const d = Object.fromEntries(new FormData(form)) as Record<string, string>;
      const r = await f.send(d);
      if (r.ok) form.reset();
    }}>
      <RequiredNote />
      <NoticeBox n={f.notice} />
      <Field label="Current password" required error={f.errors.currentPassword}><input name="currentPassword" type="password" required className={inputCls} autoComplete="current-password" /></Field>
      <Field label="New password" required hint="(at least 8 characters)" error={f.errors.newPassword}><input name="newPassword" type="password" required minLength={8} className={inputCls} autoComplete="new-password" /></Field>
      <SubmitButton busy={f.busy}>Change password</SubmitButton>
    </form>
  );
}
