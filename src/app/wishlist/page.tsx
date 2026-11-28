import Link from "next/link";
import { notFound } from "next/navigation";
import ProductCard from "@/components/ProductCard";
import WishlistRemove from "@/components/shop/WishlistRemove";
import { requirePageUser } from "@/lib/auth/page-guard";
import { getStorefrontConfig } from "@/lib/storefront-config";
import { getWishlist } from "@/lib/wishlist/service";

export const metadata = { title: "Wishlist", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function WishlistPage() {
  if (!(await getStorefrontConfig()).features.wishlist) notFound();
  const user = await requirePageUser(["CUSTOMER"]);
  const items = await getWishlist(user.id);
  return (
    <main className="mx-auto max-w-6xl p-4">
      <h1 className="mb-4 text-2xl font-bold">Wishlist</h1>
      {items.length === 0 ? (
        <p className="rounded-xl border border-line bg-white p-6">Nothing saved yet. <Link href="/" className="font-semibold underline">Browse products</Link> and tap “Save to wishlist”.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {items.map((p) => <li key={p.id}><ProductCard p={p} /><WishlistRemove productId={p.id} /></li>)}
        </ul>
      )}
    </main>
  );
}
