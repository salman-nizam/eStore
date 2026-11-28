import Link from "next/link";
import { ResetForm } from "@/components/ForgotForms";

export const metadata = { title: "Choose a new password", robots: { index: false } };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const token = (await searchParams).token;
  return (
    <main className="mx-auto max-w-md p-6">
      <h1 className="mb-6 text-2xl font-bold">Choose a new password</h1>
      {token ? <ResetForm token={token} /> : (
        <p className="rounded-lg border border-danger bg-white p-4 text-danger">This link is incomplete. <Link href="/forgot-password" className="underline">Request a new reset link</Link>.</p>
      )}
    </main>
  );
}
