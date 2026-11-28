import ProductListing from "@/components/ProductListing";
import { parseFilters } from "@/lib/catalog/filters";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
export const metadata = { title: "Sale", description: "Lighting products on sale." };
export const dynamic = "force-dynamic";

export default async function SalePage({ searchParams }: Props) {
  const filters = parseFilters(await searchParams);
  return (
    <main className="mx-auto max-w-6xl p-4">
      <h1 className="mb-1 text-2xl font-bold">Sale</h1>
      <p className="mb-4 text-muted">Products with a reduced price right now.</p>
      <ProductListing basePath="/sale" filters={filters} onSale />
    </main>
  );
}
