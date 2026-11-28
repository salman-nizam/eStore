import PromotionsManager from "@/components/admin/PromotionsManager";
import { requirePageUser } from "@/lib/auth/page-guard";
import { getBanner, listPromotions } from "@/lib/promotions/service";

export const dynamic = "force-dynamic";
export const metadata = { title: "Offers" };

export default async function AdminPromotions() {
  await requirePageUser(["OWNER"]);
  const [promos, banner] = await Promise.all([listPromotions(), getBanner()]);
  return (
    <main>
      <h1 className="mb-1 text-2xl font-bold">Offers and banner</h1>
      <p className="mb-4 text-muted">Discount codes, automatic offers and the strip shown at the top of every page. Only the Owner can change these. One offer applies per order: the one that saves the customer most.</p>
      <PromotionsManager initial={JSON.parse(JSON.stringify(promos))} banner={banner} />
    </main>
  );
}
