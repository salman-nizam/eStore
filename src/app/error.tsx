"use client";
import { useReportError } from "@/components/ReportClientError";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useReportError(error);
  return (
    <main className="mx-auto max-w-lg p-8 text-center">
      <h1 className="mb-2 text-2xl font-bold">Something went wrong</h1>
      <p className="mb-4 text-muted">We have been told about it. Please try again, and if it keeps happening contact the store.</p>
      <button onClick={reset} className="min-h-11 rounded bg-amber px-4 font-semibold text-navy">Try again</button>
    </main>
  );
}
