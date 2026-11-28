import Link from "next/link";
import type { Facets } from "@/lib/catalog/queries";
import { hasActiveFilters, toQuery, type Filters } from "@/lib/catalog/filters";
import { formatPKR } from "@/lib/format";

/** Plain GET form (works without JavaScript). Checkbox groups combine with OR inside a group and AND between groups. */
export default function FilterPanel({ basePath, filters, facets }: { basePath: string; filters: Filters; facets: Facets }) {
  const empty = facets.attributes.length === 0 && facets.brands.length === 0 && !facets.price;
  if (empty && !hasActiveFilters(filters)) return null;
  const box = "h-5 w-5 accent-amber";
  return (
    <details open className="rounded-xl border border-line bg-white p-4 md:open:block" aria-label="Filters">
      <summary className="min-h-11 cursor-pointer font-semibold md:hidden">Filters</summary>
      <form method="get" action={basePath} className="space-y-5">
        {filters.q && <input type="hidden" name="q" value={filters.q} />}
        {filters.sort !== (filters.q ? "relevance" : "newest") && <input type="hidden" name="sort" value={filters.sort} />}

        {facets.attributes.map((a) => (
          <fieldset key={a.key}>
            <legend className="mb-1 font-semibold">{a.label}{a.unit ? ` (${a.unit})` : ""}</legend>
            {a.values.map((v) => (
              <label key={v.value} className="flex min-h-11 items-center gap-2">
                <input type="checkbox" className={box} name={`a.${a.key}`} value={v.value} defaultChecked={filters.attrs[a.key]?.includes(v.value)} />
                <span>{v.value}</span><span className="text-sm text-muted">({v.count})</span>
              </label>
            ))}
          </fieldset>
        ))}

        {facets.brands.length > 0 && (
          <fieldset>
            <legend className="mb-1 font-semibold">Brand</legend>
            {facets.brands.map((b) => (
              <label key={b.slug} className="flex min-h-11 items-center gap-2">
                <input type="checkbox" className={box} name="brand" value={b.slug} defaultChecked={filters.brands.includes(b.slug)} />
                <span>{b.name}</span><span className="text-sm text-muted">({b.count})</span>
              </label>
            ))}
          </fieldset>
        )}

        {facets.price && (
          <fieldset>
            <legend className="mb-1 font-semibold">Price (Rs.)</legend>
            <div className="flex items-center gap-2">
              <input aria-label="Minimum price" name="min" type="number" min={0} inputMode="numeric" placeholder={String(facets.price.min)} defaultValue={filters.minPrice ?? ""} className="min-h-11 w-full rounded-lg border border-line px-2" />
              <span>to</span>
              <input aria-label="Maximum price" name="max" type="number" min={0} inputMode="numeric" placeholder={String(facets.price.max)} defaultValue={filters.maxPrice ?? ""} className="min-h-11 w-full rounded-lg border border-line px-2" />
            </div>
            <p className="mt-1 text-xs text-muted">Range here: {formatPKR(facets.price.min)} to {formatPKR(facets.price.max)}</p>
          </fieldset>
        )}

        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" className={box} name="instock" value="1" defaultChecked={filters.inStock} /> <span>In stock only</span>
        </label>

        <div className="flex gap-2">
          <button className="min-h-11 flex-1 rounded-lg bg-amber px-4 font-semibold text-navy">Apply</button>
          {hasActiveFilters(filters) && (
            <Link href={`${basePath}${toQuery(filters, { brands: [], attrs: {}, inStock: false, minPrice: null, maxPrice: null, page: 1 })}`} className="inline-flex min-h-11 items-center rounded-lg border border-line px-4">Clear</Link>
          )}
        </div>
      </form>
    </details>
  );
}
