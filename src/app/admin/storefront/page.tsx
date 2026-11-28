import StorefrontSettings from "@/components/admin/StorefrontSettings";
import { requirePageUser } from "@/lib/auth/page-guard";
import { getStorefrontConfig } from "@/lib/storefront-config";

export const dynamic = "force-dynamic";
export const metadata = { title: "Storefront sections" };

export default async function AdminStorefront() {
  await requirePageUser(["OWNER"]);
  return (
    <main>
      <h1 className="mb-1 text-2xl font-bold">Storefront sections</h1>
      <p className="mb-4 text-muted">Choose what customers see. Only the Owner can change these.</p>
      <StorefrontSettings initial={await getStorefrontConfig()} />
    </main>
  );
}
