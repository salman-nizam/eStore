import Link from "next/link";
import AuthForm from "@/components/AuthForm";

export const metadata = { title: "Create account" };

export default function RegisterPage() {
  return (
    <main className="mx-auto max-w-md p-6">
      <h1 className="mb-6 text-2xl font-bold">Create account</h1>
      <AuthForm mode="register" />
      <p className="mt-4 text-muted">
        Already registered? <Link href="/login" className="font-semibold text-navy underline">Sign in</Link>
      </p>
    </main>
  );
}
