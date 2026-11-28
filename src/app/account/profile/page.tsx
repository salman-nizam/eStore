import AddressBook from "@/components/account/AddressBook";
import ContactForm from "@/components/account/ContactForm";
import ProfileForm from "@/components/account/ProfileForm";
import { requirePageUser } from "@/lib/auth/page-guard";
import { MAX_ADDRESSES, getAccount, listAddresses } from "@/lib/account/service";
import { PROVINCES } from "@/lib/account/schemas";

export const metadata = { title: "Profile" };

export default async function ProfilePage() {
  const u = await requirePageUser();
  const [acct, rows] = await Promise.all([getAccount(u.id), listAddresses(u.id)]);
  const card = "rounded-xl border border-line bg-white p-4";
  return (
    <main className="space-y-8">
      <h1 className="text-2xl font-bold">Profile</h1>
      <section id="name" aria-labelledby="h-name" className={card}><h2 id="h-name" className="mb-3 text-lg font-bold">Name</h2><ProfileForm name={acct?.name ?? ""} /></section>
      <section id="contact" aria-labelledby="h-contact" className={card}><h2 id="h-contact" className="mb-3 text-lg font-bold">Contact details</h2><ContactForm email={acct?.email ?? ""} mobile={acct?.mobile ?? ""} /></section>
      <section id="addresses" aria-labelledby="h-addr"><h2 id="h-addr" className="mb-3 text-lg font-bold">Addresses</h2>
        <AddressBook initial={rows.map((a) => ({ id: a.id, recipientName: a.recipientName, mobile: a.mobile, province: a.province, city: a.city, area: a.area, line1: a.line1, postalCode: a.postalCode, isDefault: a.isDefault }))} provinces={PROVINCES} max={MAX_ADDRESSES} />
      </section>
    </main>
  );
}
