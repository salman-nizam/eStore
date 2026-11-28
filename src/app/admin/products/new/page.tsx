import { redirect } from "next/navigation";
import { requirePageUser } from "@/lib/auth/page-guard";
import { can } from "@/lib/permissions";
import ProductForm from "@/components/admin/ProductForm";
import { loadFormOptions } from "@/components/admin/form-options";

export const dynamic = "force-dynamic";

export default async function NewProduct() {
  const me = await requirePageUser(["OWNER", "STAFF"]);
  if (!can(me, "products.create")) redirect("/admin");
  return (
    <main>
      <h1 className="mb-4 text-2xl font-bold">Add product</h1>
      <ProductForm canAddCategory={me.role === "OWNER"} options={await loadFormOptions()} />
    </main>
  );
}
