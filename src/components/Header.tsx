import Link from "next/link";
import { cookies } from "next/headers";
import UserMenu from "./UserMenu";
import { SESSION_COOKIE, validateSession } from "@/lib/auth/sessions";
import { CART_COOKIE, cartCount } from "@/lib/cart/service";
import { getCategoryTree } from "@/lib/catalog/queries";
import BannerTicker from "./BannerTicker";
import { getBanner, liveBannerItems } from "@/lib/promotions/service";
import { getSetting } from "@/lib/settings";
import { getStorefrontConfig } from "@/lib/storefront-config";

export default async function Header() {
  const jar = await cookies();
  const [name, tree, cfg, user, banner] = await Promise.all([
    getSetting("store.name", "Lighting Store"),
    getCategoryTree(),
    getStorefrontConfig(),
    validateSession(jar.get(SESSION_COOKIE)?.value),
    getBanner(),
  ]);
  const guest = jar.get(CART_COOKIE)?.value;
  const isAdmin = Boolean(user && user.role !== "CUSTOMER");
  const count = isAdmin ? 0 : await cartCount(user ? { userId: user.id } : guest ? { guestToken: guest } : null);
  const menu = [
    ...(isAdmin ? [{ href: "/admin", label: "Admin" }] : [{ href: "/account/orders", label: "My orders" }]),
    { href: "/account", label: "My account" },
    { href: "/account/profile", label: "Profile" },
    { href: "/account/password", label: "Change password" },
  ];
  return (
    <>
    {liveBannerItems(banner).length > 0 && <BannerTicker items={liveBannerItems(banner).map(({ text, linkUrl }) => ({ text, linkUrl }))} />}
    <header className="border-b border-line bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
        <Link href="/" className="text-xl font-bold text-navy">{name}</Link>
        {cfg.features.search && (
          <form action="/search" method="get" role="search" className="order-last flex w-full gap-2 md:order-none md:max-w-md md:flex-1">
            <input type="search" name="q" aria-label="Search products" placeholder="Search bulbs, panels, SKU…" maxLength={100} className="min-h-11 w-full rounded-lg border border-line px-3" />
            <button className="min-h-11 rounded-lg bg-navy px-4 font-semibold text-white">Search</button>
          </form>
        )}
        <nav className="flex items-center gap-2 text-sm">
          {user && !isAdmin && cfg.features.wishlist && <Link href="/wishlist" className="inline-flex min-h-11 items-center rounded-lg px-3 font-medium">Wishlist</Link>}
          {!isAdmin && <Link href="/cart" aria-label={`Cart, ${count} item${count === 1 ? "" : "s"}`} className="inline-flex min-h-11 items-center gap-2 rounded-lg px-3 font-medium">
            Cart <span className="inline-flex min-w-6 items-center justify-center rounded-full bg-amber px-2 text-sm font-bold text-navy">{count}</span>
          </Link>}
          {user ? (
            <UserMenu name={user.name} items={menu} />
          ) : (
            <>
              <Link href="/login" className="inline-flex min-h-11 items-center rounded-lg px-3 font-medium">Sign in</Link>
              <Link href="/register" className="inline-flex min-h-11 items-center rounded-lg bg-amber px-3 font-semibold text-navy">Register</Link>
            </>
          )}
        </nav>
      </div>
      <nav aria-label="Categories" className="border-t border-line bg-surface">
        <ul className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4">
          <li><Link href="/sale" className="inline-flex min-h-11 items-center whitespace-nowrap px-3 text-sm font-bold text-danger hover:underline">Sale</Link></li>
          {tree.map((c) => (
            <li key={c.id}>
              <Link href={`/c/${c.slug}`} className="inline-flex min-h-11 items-center whitespace-nowrap px-3 text-sm font-medium text-navy hover:underline">{c.name}</Link>
            </li>
          ))}
        </ul>
      </nav>
    </header>
    </>
  );
}
