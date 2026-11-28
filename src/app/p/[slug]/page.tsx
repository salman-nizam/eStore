import Link from "next/link";
import { notFound } from "next/navigation";
import { getProductBySlug } from "@/lib/catalog/queries";
import { effectivePrice, formatPKR } from "@/lib/format";
import { cookies } from "next/headers";
import AddToCart from "@/components/shop/AddToCart";
import WishlistButton from "@/components/shop/WishlistButton";
import { SESSION_COOKIE, validateSession } from "@/lib/auth/sessions";
import { getStorefrontConfig } from "@/lib/storefront-config";
import ReviewForm from "@/components/shop/ReviewForm";
import Stars from "@/components/shop/Stars";
import { hasBought, myReview, ratingSummaries, visibleReviews } from "@/lib/reviews/service";
import { wishlistProductIds } from "@/lib/wishlist/service";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  const p = await getProductBySlug((await params).slug);
  if (!p) return { title: "Product not found" };
  const description = p.seoDescription ?? p.shortDescription ?? undefined;
  const img = p.images[0]?.url;
  return {
    title: p.seoTitle ?? p.name, description,
    alternates: { canonical: `/p/${p.slug}` },
    openGraph: { title: p.seoTitle ?? p.name, description, url: `/p/${p.slug}`, type: "website", images: img ? [{ url: img }] : undefined },
  };
}

export default async function ProductPage({ params }: Props) {
  const p = await getProductBySlug((await params).slug);
  if (!p) notFound();
  const { features } = await getStorefrontConfig();
  const user = await validateSession((await cookies()).get(SESSION_COOKIE)?.value);
  const wishlisted = user && features.wishlist ? (await wishlistProductIds(user.id)).includes(p.id) : false;

  const [reviews, summary, mine, bought] = await Promise.all([
    visibleReviews(p.id), ratingSummaries([p.id]),
    user?.role === "CUSTOMER" ? myReview(user.id, p.id) : null,
    user?.role === "CUSTOMER" ? hasBought(user.id, p.id) : false,
  ]);
  const rating = summary.get(p.id);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: p.name,
    description: p.shortDescription ?? undefined,
    brand: p.brand ? { "@type": "Brand", name: p.brand.name } : undefined,
    image: p.images.map((i) => i.url),
    aggregateRating: rating ? { "@type": "AggregateRating", ratingValue: rating.avg, reviewCount: rating.count } : undefined,
    offers: p.variants.map((v) => ({
      "@type": "Offer", sku: v.sku, priceCurrency: "PKR", price: effectivePrice(v),
      availability: v.stock > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
    })),
  };

  return (
    <main className="mx-auto max-w-6xl p-4">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <nav aria-label="Breadcrumb" className="mb-3 text-sm text-muted">
        <Link href="/" className="underline">Home</Link> / <Link href={`/c/${p.category.slug}`} className="underline">{p.category.name}</Link> / {p.name}
      </nav>
      <div className="grid gap-6 md:grid-cols-2">
        <div>
          <div className="flex aspect-square items-center justify-center overflow-hidden rounded-xl border border-line bg-white">
            {p.images[0] ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={p.images[0].url} alt={p.images[0].alt ?? p.name} className="h-full w-full object-contain" />
            ) : <span className="text-muted">No image</span>}
          </div>
          {p.images.length > 1 && (
            <ul className="mt-2 flex gap-2 overflow-x-auto">
              {p.images.slice(1).map((im) => (
                <li key={im.id} className="h-20 w-20 shrink-0 overflow-hidden rounded-lg border border-line bg-white">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={im.url} alt={im.alt ?? p.name} className="h-full w-full object-contain" loading="lazy" />
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          {p.brand && <p className="text-sm text-muted">{p.brand.name}</p>}
          <h1 className="mb-2 text-2xl font-bold">{p.name}</h1>
          {rating && <p className="mb-2"><a href="#reviews" className="underline"><Stars value={rating.avg} count={rating.count} /></a></p>}
          {p.shortDescription && <p className="mb-4 text-muted">{p.shortDescription}</p>}
          {p.warrantyMonths ? <p className="mb-4 text-sm">Warranty: {p.warrantyMonths} months</p> : null}

          {user && user.role !== "CUSTOMER" ? (
            <p className="rounded-lg border border-line bg-surface p-3 text-sm text-muted">You are signed in as {user.role.toLowerCase()}. Shopping is for customer accounts. <Link href={`/admin/products`} className="underline">Edit products</Link></p>
          ) : p.variants.length > 0 ? (
            <AddToCart bulkPricing={features.bulkPricing} variants={p.variants.map((v) => ({ id: v.id, label: v.label, sku: v.sku, price: v.price, salePrice: v.salePrice, stock: v.stock, reorderLevel: v.reorderLevel, minOrderQty: v.minOrderQty, tiers: v.tiers.map((t) => ({ minQty: t.minQty, price: t.price })) }))} />
          ) : <p className="text-muted">Currently unavailable.</p>}
          {features.wishlist && !(user && user.role !== "CUSTOMER") && <div className="mt-4"><WishlistButton productId={p.id} initial={wishlisted} signedIn={Boolean(user)} /></div>}
        </div>
      </div>

      {p.attributeValues.length > 0 && (
        <section className="mt-8" aria-labelledby="specs">
          <h2 id="specs" className="mb-2 text-lg font-bold">Specifications</h2>
          <dl className="grid max-w-xl grid-cols-2 gap-x-4 gap-y-1 rounded-xl border border-line bg-white p-4">
            {p.attributeValues.map((a) => (
              <div key={a.id} className="contents"><dt className="text-muted">{a.attribute.label}</dt><dd>{a.value}{a.attribute.unit ? ` ${a.attribute.unit}` : ""}</dd></div>
            ))}
          </dl>
        </section>
      )}
      {p.description && (
        <section className="mt-8" aria-labelledby="desc">
          <h2 id="desc" className="mb-2 text-lg font-bold">Description</h2>
          <p className="max-w-2xl whitespace-pre-line">{p.description}</p>
        </section>
      )}
      <section className="mt-8" aria-labelledby="reviews-h" id="reviews">
        <h2 id="reviews-h" className="mb-2 text-lg font-bold">Customer reviews</h2>
        {rating ? <p className="mb-3"><Stars value={rating.avg} count={rating.count} /> <span className="ml-1 font-semibold">{rating.avg} out of 5</span></p> : <p className="mb-3 text-muted">No reviews yet.</p>}
        <div className="grid gap-6 md:grid-cols-[1fr_22rem]">
          <ul className="space-y-3">
            {reviews.map((r) => (
              <li key={r.id} className="rounded-xl border border-line bg-white p-4">
                <Stars value={r.rating} />
                {r.title && <p className="font-semibold">{r.title}</p>}
                <p className="whitespace-pre-line">{r.body}</p>
                <p className="mt-1 text-sm text-muted">{r.name} · Verified buyer · {new Date(r.createdAt).toLocaleDateString("en-PK", { dateStyle: "medium" })}</p>
              </li>
            ))}
          </ul>
          <div>
            {user?.role === "CUSTOMER" && (bought || mine)
              ? <ReviewForm productId={p.id} existing={mine ? { rating: mine.rating, title: mine.title, body: mine.body, isHidden: mine.isHidden } : null} />
              : user?.role === "CUSTOMER"
                ? <p className="rounded-xl border border-line bg-white p-4 text-sm text-muted">You can review this product after an order containing it has been delivered.</p>
                : !user ? <p className="rounded-xl border border-line bg-white p-4 text-sm text-muted"><Link href="/login" className="font-semibold underline">Sign in</Link> to review products you have bought.</p> : null}
          </div>
        </div>
      </section>
    </main>
  );
}
