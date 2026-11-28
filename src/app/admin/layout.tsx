import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { can } from "@/lib/permissions";
import { SESSION_COOKIE, validateSession } from "@/lib/auth/sessions";

export const metadata = { title: "Admin" };
export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await validateSession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!user) redirect("/login");
  if (user.role === "CUSTOMER") redirect("/account");
  return (
    <div className="mx-auto max-w-6xl p-4">
      <nav className="mb-4 flex items-center gap-2 border-b border-line pb-3" aria-label="Admin">
        <span className="rounded bg-navy px-2 py-1 text-sm font-semibold text-white">Admin</span>
        {user.role === "OWNER" && <Link href="/admin" className="inline-flex min-h-11 items-center px-3 font-medium">Dashboard</Link>}
        {can(user, "products.view") && <Link href="/admin/products" className="inline-flex min-h-11 items-center px-3 font-medium">Products</Link>}
        {can(user, "orders.view") && <Link href="/admin/orders" className="inline-flex min-h-11 items-center px-3 font-medium">Orders</Link>}
        {can(user, "reviews.moderate") && <Link href="/admin/reviews" className="inline-flex min-h-11 items-center px-3 font-medium">Reviews</Link>}
        {can(user, "orders.view") && <Link href="/admin/returns" className="inline-flex min-h-11 items-center px-3 font-medium">Returns</Link>}
        {user.role === "OWNER" && (
          <>
            <Link href="/admin/reports" className="inline-flex min-h-11 items-center px-3 font-medium">Reports</Link>
            <Link href="/admin/categories" className="inline-flex min-h-11 items-center px-3 font-medium">Categories</Link>
            <Link href="/admin/staff" className="inline-flex min-h-11 items-center px-3 font-medium">Staff</Link>
            <Link href="/admin/promotions" className="inline-flex min-h-11 items-center px-3 font-medium">Offers</Link>
            <Link href="/admin/notifications" className="inline-flex min-h-11 items-center px-3 font-medium">Notifications</Link>
            <Link href="/admin/errors" className="inline-flex min-h-11 items-center px-3 font-medium">Errors</Link>
            <Link href="/admin/store" className="inline-flex min-h-11 items-center px-3 font-medium">Store settings</Link>
            <Link href="/admin/storefront" className="inline-flex min-h-11 items-center px-3 font-medium">Storefront sections</Link>
          </>
        )}
        <span className="ml-auto text-sm text-muted">{user.name} ({user.role})</span>
      </nav>
      {children}
    </div>
  );
}
