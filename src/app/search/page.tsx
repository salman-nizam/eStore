import { notFound } from "next/navigation";
import ProductListing from "@/components/ProductListing";
import { parseFilters } from "@/lib/catalog/filters";
import { getStorefrontConfig } from "@/lib/storefront-config";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ searchParams }: Props) {
  const q = parseFilters(await searchParams).q;
  return { title: q ? `Search: ${q}` : "Search", robots: { index: false } };
}

export default async function SearchPage({ searchParams }: Props) {
  if (!(await getStorefrontConfig()).features.search) notFound();
  const filters = parseFilters(await searchParams);
  return (
    <main className="mx-auto max-w-6xl p-4">
      <h1 className="mb-3 text-2xl font-bold">{filters.q ? <>Results for “{filters.q}”</> : "Search"}</h1>
      {filters.q ? <ProductListing basePath="/search" filters={filters} /> : <p className="text-muted">Type a product name, SKU or wattage (for example “9W”) in the search box.</p>}
    </main>
  );
}
