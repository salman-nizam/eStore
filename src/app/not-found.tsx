import Link from "next/link";

export const metadata = { title: "Page not found", robots: { index: false } };

export default function NotFound() {
  return (
    <main className="mx-auto max-w-xl p-8 text-center">
      <h1 className="mb-2 text-2xl font-bold">We could not find that page</h1>
      <p className="mb-4 text-muted">The link may be old, or the product may no longer be sold.</p>
      <Link href="/" className="inline-flex min-h-11 items-center rounded-lg bg-amber px-5 font-semibold text-navy">Go to the shop</Link>
    </main>
  );
}
