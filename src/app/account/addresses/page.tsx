import AddressBook from "@/components/account/AddressBook";
import { requirePageUser } from "@/lib/auth/page-guard";
import { MAX_ADDRESSES, listAddresses } from "@/lib/account/service";
import { PROVINCES } from "@/lib/account/schemas";

export const metadata = { title: "Addresses" };

export default async function AddressesPage() {
  const u = await requirePageUser();
  const rows = await listAddresses(u.id);
  return (
    <main>
      <h1 className="mb-4 text-2xl font-bold">Addresses</h1>
      <AddressBook initial={rows.map((a) => ({ id: a.id, recipientName: a.recipientName, mobile: a.mobile, province: a.province, city: a.city, area: a.area, line1: a.line1, postalCode: a.postalCode, isDefault: a.isDefault }))} provinces={PROVINCES} max={MAX_ADDRESSES} />
    </main>
  );
}
