import Link from "next/link";
import { requirePageUser } from "@/lib/auth/page-guard";
import { getAccount, listAddresses } from "@/lib/account/service";

export const metadata = { title: "My account" };

export default async function AccountPage() {
  const u = await requirePageUser();
  const [acct, addrs] = await Promise.all([getAccount(u.id), listAddresses(u.id)]);
  const def = addrs.find((a) => a.isDefault);
  return (
    <main>
      <h1 className="mb-4 text-2xl font-bold">My account</h1>
      <dl className="space-y-2 rounded-xl border border-line bg-white p-4">
        <div><dt className="text-sm text-muted">Name</dt><dd>{acct?.name}</dd></div>
        <div><dt className="text-sm text-muted">Email</dt><dd>{acct?.email ?? "Not set"}</dd></div>
        <div><dt className="text-sm text-muted">Mobile</dt><dd>{acct?.mobile ?? "Not set"}</dd></div>
        <div><dt className="text-sm text-muted">Default address</dt><dd>{def ? `${def.line1}, ${def.area}, ${def.city}` : <Link href="/account/profile#addresses" className="underline">Add an address</Link>}</dd></div>
      </dl>
    </main>
  );
}
