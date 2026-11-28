import { notFound, redirect } from "next/navigation";
import { requirePageUser } from "@/lib/auth/page-guard";
import { can } from "@/lib/permissions";
import { z } from "zod";
import ProductForm, { type FormProduct } from "@/components/admin/ProductForm";
import { loadFormOptions } from "@/components/admin/form-options";
import { getProductForAdmin } from "@/lib/catalog/admin";

export const dynamic = "force-dynamic";

export default async function EditProduct({ params }: { params: Promise<{ id: string }> }) {
  const me = await requirePageUser(["OWNER", "STAFF"]);
  if (!can(me, "products.edit") && !can(me, "stock.adjust") && !can(me, "products.archive")) redirect("/admin");
  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const p = await getProductForAdmin(id.data);
  if (!p) notFound();
  const initial: FormProduct = {
    id: p.id, name: p.name, categoryId: p.categoryId, brand: p.brand?.name ?? "", shortDescription: p.shortDescription ?? "",
    description: p.description ?? "", warrantyMonths: p.warrantyMonths, status: p.status,
    attributes: Object.fromEntries(p.attributeValues.map((a) => [a.attribute.key, a.value])),
    images: p.images.map((i) => ({ url: i.url, alt: i.alt ?? "" })),
    variants: p.variants.map((v) => ({
      id: v.id, sku: v.sku, label: v.label, price: v.price, salePrice: v.salePrice, stock: v.stock, reorderLevel: v.reorderLevel,
      minOrderQty: v.minOrderQty, isActive: v.isActive, tiers: v.tiers.map((t) => ({ minQty: t.minQty, price: t.price })),
    })),
  };
  return (
    <main>
      <h1 className="mb-4 text-2xl font-bold">Edit product</h1>
      <ProductForm canAddCategory={me.role === "OWNER"} options={await loadFormOptions()} initial={initial} perms={{ edit: can(me, "products.edit"), stock: can(me, "stock.adjust"), archive: can(me, "products.archive") }} />
    </main>
  );
}
