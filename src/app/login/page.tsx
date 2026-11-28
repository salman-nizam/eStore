import Link from "next/link";
import AuthForm from "@/components/AuthForm";

export const metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <main className="mx-auto max-w-md p-6">
      <h1 className="mb-6 text-2xl font-bold">Sign in</h1>
      <AuthForm mode="login" />
      <p className="mt-4 text-muted">
        New here? <Link href="/register" className="font-semibold text-navy underline">Create an account</Link>
      </p>
    </main>
  );
}
