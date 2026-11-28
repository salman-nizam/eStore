import CategoryManager from "@/components/admin/CategoryManager";
import { listCategoriesForAdmin } from "@/lib/catalog/admin";
import { requirePageUser } from "@/lib/auth/page-guard";

export const dynamic = "force-dynamic";
export const metadata = { title: "Categories" };

export default async function AdminCategories() {
  await requirePageUser(["OWNER"]);
  return (
    <main>
      <h1 className="mb-4 text-2xl font-bold">Categories</h1>
      <CategoryManager rows={await listCategoriesForAdmin()} />
    </main>
  );
}
