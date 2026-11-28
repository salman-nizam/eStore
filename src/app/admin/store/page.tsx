import StoreSettingsForm from "@/components/admin/StoreSettingsForm";
import { requirePageUser } from "@/lib/auth/page-guard";
import { getStoreSettings } from "@/lib/store-config";

export const dynamic = "force-dynamic";
export const metadata = { title: "Store settings" };

export default async function AdminStore() {
  await requirePageUser(["OWNER"]);
  return (
    <main>
      <h1 className="mb-1 text-2xl font-bold">Store settings</h1>
      <p className="mb-4 text-muted">Store name, shipping, payment methods and bank details. Only the Owner can change these.</p>
      <StoreSettingsForm initial={await getStoreSettings()} />
    </main>
  );
}
