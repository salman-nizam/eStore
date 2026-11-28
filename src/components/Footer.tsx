import Link from "next/link";
import { getSetting } from "@/lib/settings";

export default async function Footer() {
  const name = await getSetting("store.name", "Lighting Store");
  return (
    <footer className="mt-10 border-t border-line bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-4 text-sm text-muted">
        <span>© {new Date().getFullYear()} {name}</span>
        <nav aria-label="Footer"><Link href="/returns" className="inline-flex min-h-11 items-center underline">Return Policy</Link></nav>
      </div>
    </footer>
  );
}
