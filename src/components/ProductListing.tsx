import Link from "next/link";
import FilterPanel from "./FilterPanel";
import ProductCard from "./ProductCard";
import { getFacets, listProducts } from "@/lib/catalog/queries";
import { SORT_LABELS, toQuery, type Filters, type Sort } from "@/lib/catalog/filters";

/** Product grid with filters, sorting and pagination. Used by category pages and search. */
export default async function ProductListing({ basePath, filters, categoryIds, onSale }: { basePath: string; filters: Filters; categoryIds?: string[]; onSale?: boolean }) {
  const opts = { categoryIds, onSale, q: filters.q, brands: filters.brands, attrs: filters.attrs, inStock: filters.inStock, minPrice: filters.minPrice, maxPrice: filters.maxPrice };
  const [result, facets] = await Promise.all([listProducts({ ...opts, page: filters.page, sort: filters.sort, pageSize: 24 }), getFacets(opts)]);
  const sorts = (Object.keys(SORT_LABELS) as Sort[]).filter((s) => s !== "relevance" || filters.q);
  const href = (over: Partial<Filters>) => `${basePath}${toQuery(filters, over)}`;

  return (
    <div className="grid gap-4 md:grid-cols-[16rem_1fr]">
      <aside><FilterPanel basePath={basePath} filters={filters} facets={facets} /></aside>
      <section aria-label="Products">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <p className="text-muted" role="status">{result.total} product{result.total === 1 ? "" : "s"}</p>
          <div className="flex flex-wrap gap-1 text-sm">
            {sorts.map((s) => (
              <Link key={s} href={href({ sort: s, page: 1 })} aria-current={s === filters.sort} className={`inline-flex min-h-11 items-center rounded-lg px-3 ${s === filters.sort ? "bg-navy text-white" : "border border-line bg-white"}`}>{SORT_LABELS[s]}</Link>
            ))}
          </div>
        </div>
        {result.items.length ? (
          <ul className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            {result.items.map((p) => <li key={p.id}><ProductCard p={p} /></li>)}
          </ul>
        ) : (
          <p className="rounded-xl border border-line bg-white p-6 text-muted">No products match. Try removing a filter{filters.q ? " or checking the spelling" : ""}.</p>
        )}
        {result.pages > 1 && (
          <nav aria-label="Pages" className="mt-6 flex items-center justify-center gap-3">
            {filters.page > 1 && <Link href={href({ page: filters.page - 1 })} className="inline-flex min-h-11 items-center rounded-lg border border-line bg-white px-4">Previous</Link>}
            <span className="text-sm text-muted">Page {filters.page} of {result.pages}</span>
            {filters.page < result.pages && <Link href={href({ page: filters.page + 1 })} className="inline-flex min-h-11 items-center rounded-lg border border-line bg-white px-4">Next</Link>}
          </nav>
        )}
      </section>
    </div>
  );
}
