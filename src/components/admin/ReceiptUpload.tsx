"use client";

import { useState } from "react";

/** Uploads one receipt image from the computer and hands back its private file name. */
export default function ReceiptUpload({ id, label, value, onChange, error }: { id: string; label: string; value: string; onChange: (v: string) => void; error?: string }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.currentTarget, file = input.files?.[0];
    if (!file) return;
    setBusy(true); setMsg(null);
    const fd = new FormData(); fd.append("file", file);
    const res = await fetch("/api/admin/receipts", { method: "POST", body: fd });
    const data = await res.json().catch(() => ({}));
    setBusy(false); input.value = "";
    if (res.ok) { onChange(data.file); setPreview(URL.createObjectURL(file)); } else setMsg(data.error ?? "Upload failed");
  }
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium">{label}</label>
      <input id={id} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={pick} className="block w-full text-sm" />
      {busy && <p className="text-sm text-muted">Uploading…</p>}
      {value && <p className="text-sm text-success">Receipt attached. {preview && <><a href={preview} target="_blank" rel="noopener" className="underline">Preview</a> · </>}<button type="button" onClick={() => { onChange(""); setPreview(null); }} className="underline">Remove</button></p>}
      {(msg || error) && <p className="text-sm text-danger">{msg ?? error}</p>}
    </div>
  );
}
