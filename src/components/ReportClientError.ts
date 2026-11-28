"use client";
import { useEffect } from "react";

/** Server-side render errors already reach the server log (they carry a digest); only genuine browser errors are reported. */
export function useReportError(error: Error & { digest?: string }) {
  useEffect(() => {
    if (error.digest) return;
    void fetch("/api/client-error", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: error.message, stack: error.stack, path: location.pathname }) }).catch(() => {});
  }, [error]);
}
