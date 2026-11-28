"use client";
import { useReportError } from "@/components/ReportClientError";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useReportError(error);
  return (
    <html lang="en">
      <body style={{ fontFamily: "sans-serif", textAlign: "center", padding: "3rem" }}>
        <h1>Something went wrong</h1>
        <p>Please try again in a moment.</p>
        <button onClick={reset} style={{ minHeight: 44, padding: "0 16px" }}>Try again</button>
      </body>
    </html>
  );
}
