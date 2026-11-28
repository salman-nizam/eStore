import Link from "next/link";
import { requirePageUser } from "@/lib/auth/page-guard";

export const dynamic = "force-dynamic";

const tabs = [
  { href: "/account", label: "Overview" },
  { href: "/account/orders", label: "My orders" },
  { href: "/account/profile", label: "Profile" },
  { href: "/account/password", label: "Change password" },
];

export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  await requirePageUser();
  return (
    <div className="mx-auto max-w-4xl p-4 md:grid md:grid-cols-[13rem_1fr] md:gap-6">
      <nav aria-label="Account" className="mb-4 flex gap-1 overflow-x-auto md:mb-0 md:flex-col">
        {tabs.map((t) => <Link key={t.href} href={t.href} className="inline-flex min-h-11 items-center whitespace-nowrap rounded-lg px-3 font-medium hover:bg-white">{t.label}</Link>)}
      </nav>
      <div className="max-w-xl">{children}</div>
    </div>
  );
}
