import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, validateSession } from "@/lib/auth/sessions";
import ProductCard from "@/components/ProductCard";
import { getCategoryTree, listProducts } from "@/lib/catalog/queries";
import { getStorefrontConfig } from "@/lib/storefront-config";

export default async function Home() {
  const me = await validateSession((await cookies()).get(SESSION_COOKIE)?.value);
  if (me && me.role !== "CUSTOMER") redirect("/admin"); // the Owner and staff start in Admin

  const { homeBlocks } = await getStorefrontConfig();
  const [tree, latest, sale] = await Promise.all([
    homeBlocks.categoryTiles ? getCategoryTree() : [],
    homeBlocks.newArrivals ? listProducts({ pageSize: 8, sort: "newest" }) : null,
    listProducts({ pageSize: 4, sort: "newest", onSale: true }),
  ]);
  return (
    <main className="mx-auto max-w-6xl space-y-10 p-4">
      {homeBlocks.categoryTiles && tree.length > 0 && (
      <section aria-labelledby="cats">
        <h2 id="cats" className="mb-3 text-xl font-bold">Shop by category</h2>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {tree.map((c) => (
            <li key={c.id}>
              <Link href={`/c/${c.slug}`} className="flex min-h-20 items-center justify-center rounded-xl border border-line bg-white p-3 text-center font-semibold hover:border-navy">{c.name}</Link>
            </li>
          ))}
        </ul>
      </section>
      )}
      {sale.items.length > 0 && (
      <section aria-labelledby="sale">
        <div className="mb-3 flex items-center justify-between"><h2 id="sale" className="text-xl font-bold">Sale items</h2><Link href="/sale" className="font-semibold underline">See all sale items</Link></div>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {sale.items.map((p) => <li key={p.id}><ProductCard p={p} /></li>)}
        </ul>
      </section>
      )}
      {homeBlocks.newArrivals && latest && (
      <section aria-labelledby="new">
        <h2 id="new" className="mb-3 text-xl font-bold">New arrivals</h2>
        {latest.items.length ? (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {latest.items.map((p) => <li key={p.id}><ProductCard p={p} /></li>)}
          </ul>
        ) : (
          <p className="text-muted">Products are coming soon.</p>
        )}
      </section>
      )}
    </main>
  );
}
