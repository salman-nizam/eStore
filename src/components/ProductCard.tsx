import Link from "next/link";
import { cookies } from "next/headers";
import { cache } from "react";
import Stars from "@/components/shop/Stars";
import TileBuy from "@/components/shop/TileBuy";
import { SESSION_COOKIE, validateSession } from "@/lib/auth/sessions";
import type { ProductCardData } from "@/lib/catalog/queries";

/** Owner and staff browse the shop but do not buy, so quick add is hidden for them. Looked up once per request. */
const canBuy = cache(async () => {
  const u = await validateSession((await cookies()).get(SESSION_COOKIE)?.value);
  return !u || u.role === "CUSTOMER";
});

export default async function ProductCard({ p }: { p: ProductCardData }) {
  return (
    <div className="flex h-full flex-col rounded-xl border border-line bg-white p-3 hover:border-navy">
      <Link href={`/p/${p.slug}`} className="block">
        <div className="relative mb-3 flex aspect-square items-center justify-center overflow-hidden rounded-lg bg-surface">
          {p.onSale && <span className="absolute left-2 top-2 rounded bg-danger px-2 py-0.5 text-xs font-bold text-white">Sale</span>}
          {p.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={p.imageUrl} alt={p.imageAlt ?? p.name} className="h-full w-full object-contain" loading="lazy" />
          ) : (
            <span className="text-sm text-muted">No image</span>
          )}
        </div>
        <h3 className="line-clamp-2 min-h-10 font-medium">{p.name}</h3>
      </Link>
      {p.rating && <p className="mt-1"><Stars value={p.rating.avg} count={p.rating.count} /></p>}
      <TileBuy variants={p.variants} canBuy={await canBuy()} />
    </div>
  );
}
