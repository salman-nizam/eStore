import Link from "next/link";
import { notFound } from "next/navigation";
import ProductListing from "@/components/ProductListing";
import { getCategoryBySlug } from "@/lib/catalog/queries";
import { parseFilters } from "@/lib/catalog/filters";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props) {
  const cat = await getCategoryBySlug((await params).slug);
  if (!cat) return { title: "Category" };
  return { title: cat.name, description: `Buy ${cat.name} online in Pakistan.`, alternates: { canonical: `/c/${cat.slug}` } }; // filter and page variations all point to the main category page
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const cat = await getCategoryBySlug(slug);
  if (!cat) notFound();
  // Category pages browse; text search lives on /search.
  const filters = parseFilters({ ...(await searchParams), q: undefined });

  return (
    <main className="mx-auto max-w-6xl p-4">
      <nav aria-label="Breadcrumb" className="mb-2 text-sm text-muted">
        <Link href="/" className="underline">Home</Link> / {cat.parent && <><Link href={`/c/${cat.parent.slug}`} className="underline">{cat.parent.name}</Link> / </>}{cat.name}
      </nav>
      <h1 className="mb-3 text-2xl font-bold">{cat.name}</h1>
      {cat.children.length > 0 && (
        <ul className="mb-4 flex flex-wrap gap-2">
          {cat.children.map((c) => <li key={c.id}><Link href={`/c/${c.slug}`} className="inline-flex min-h-11 items-center rounded-full border border-line bg-white px-4 text-sm font-medium">{c.name}</Link></li>)}
        </ul>
      )}
      <ProductListing basePath={`/c/${cat.slug}`} filters={filters} categoryIds={cat.descendantIds} />
    </main>
  );
}
