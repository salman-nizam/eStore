"use client";

import { useRouter } from "next/navigation";
import { Field, NoticeBox, RequiredNote, SubmitButton, inputCls, useJsonForm } from "./ui";

export default function ProfileForm({ name }: { name: string }) {
  const f = useJsonForm("/api/account/profile", "PATCH", "Name updated");
  const router = useRouter();
  return (
    <form className="space-y-4" noValidate onSubmit={async (e) => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(e.currentTarget));
      const r = await f.send({ name: data.name });
      if (r.ok) router.refresh(); // refresh the name shown in the header
    }}>
      <RequiredNote />
      <NoticeBox n={f.notice} />
      <Field label="Full name" required error={f.errors.name}><input name="name" defaultValue={name} required className={inputCls} autoComplete="name" /></Field>
      <SubmitButton busy={f.busy}>Save name</SubmitButton>
    </form>
  );
}
