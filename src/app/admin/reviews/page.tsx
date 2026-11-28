import Link from "next/link";
import ReviewModerator from "@/components/admin/ReviewModerator";
import { requirePageUser } from "@/lib/auth/page-guard";
import { can } from "@/lib/permissions";
import { listReviewsAdmin } from "@/lib/reviews/service";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";
export const metadata = { title: "Reviews" };

export default async function AdminReviews({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const u = await requirePageUser(["OWNER", "STAFF"]);
  if (!can(u, "reviews.moderate")) redirect("/admin");
  const show = (await searchParams).show;
  const filter = show === "hidden" || show === "visible" ? show : "all";
  const rows = await listReviewsAdmin(filter);
  return (
    <main>
      <h1 className="mb-1 text-2xl font-bold">Customer reviews</h1>
      <p className="mb-4 text-muted">Hide a review to remove it from the store and from the product&apos;s rating. You can show it again at any time. Customers who bought the product write these.</p>
      <nav aria-label="Filter" className="mb-4 flex gap-2">
        {(["all", "visible", "hidden"] as const).map((f) => <Link key={f} href={f === "all" ? "/admin/reviews" : `/admin/reviews?show=${f}`} aria-current={f === filter ? "page" : undefined} className={`inline-flex min-h-11 items-center rounded-lg border px-3 text-sm font-medium ${f === filter ? "border-navy bg-navy text-white" : "border-line bg-white"}`}>{f === "all" ? "All" : f === "visible" ? "Showing" : "Hidden"}</Link>)}
      </nav>
      {rows.length === 0 ? <p className="rounded-xl border border-line bg-white p-6 text-muted">No reviews here yet.</p> : <ReviewModerator rows={JSON.parse(JSON.stringify(rows))} />}
    </main>
  );
}
