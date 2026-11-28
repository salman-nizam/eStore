import StaffManager from "@/components/admin/StaffManager";
import { listStaff } from "@/lib/admin/staff";
import { requirePageUser } from "@/lib/auth/page-guard";

export const dynamic = "force-dynamic";
export const metadata = { title: "Staff" };

export default async function AdminStaff() {
  await requirePageUser(["OWNER"]);
  const staff = await listStaff();
  return (
    <main>
      <h1 className="mb-1 text-2xl font-bold">Staff</h1>
      <p className="mb-4 text-muted">Create staff accounts and choose exactly what each person may do. Only the Owner can manage staff.</p>
      <StaffManager initial={staff.map((s) => ({ ...s, createdAt: s.createdAt.toISOString() }))} />
    </main>
  );
}
