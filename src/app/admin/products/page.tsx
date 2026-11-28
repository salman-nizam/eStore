import Link from "next/link";
import { redirect } from "next/navigation";
import { requirePageUser } from "@/lib/auth/page-guard";
import { can } from "@/lib/permissions";
import { listProductsForAdmin } from "@/lib/catalog/admin";

export const dynamic = "force-dynamic";

export default async function AdminProducts() {
  const me = await requirePageUser(["OWNER", "STAFF"]);
  if (!can(me, "products.view")) redirect("/admin");
  const rows = await listProductsForAdmin();
  return (
    <main>
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-bold">Products</h1>
        {can(me, "products.create") && <Link href="/admin/products/new" className="inline-flex min-h-11 items-center rounded-lg bg-amber px-4 font-semibold text-navy">Add product</Link>}
      </div>
      {rows.length === 0 ? <p className="rounded-xl border border-line bg-white p-6 text-muted">No products yet.</p> : (
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface text-muted"><tr><th className="p-3">Name</th><th className="p-3">Category</th><th className="p-3">Status</th><th className="p-3">Variants</th><th className="p-3">Stock</th><th className="p-3">Low stock</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-line">
                  <td className="p-3">{can(me, "products.edit") || can(me, "stock.adjust") || can(me, "products.archive") ? <Link href={`/admin/products/${r.id}`} className="font-medium underline">{r.name}</Link> : r.name}</td>
                  <td className="p-3">{r.category}</td><td className="p-3">{r.status}</td><td className="p-3">{r.variants}</td><td className="p-3">{r.stock}</td>
                  <td className="p-3">{r.low > 0 ? <span className="font-semibold text-danger">{r.low} variant{r.low > 1 ? "s" : ""}</span> : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
