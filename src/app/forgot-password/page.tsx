import { ForgotForm } from "@/components/ForgotForms";

export const metadata = { title: "Forgot password" };

export default function ForgotPasswordPage() {
  return (
    <main className="mx-auto max-w-md p-6">
      <h1 className="mb-6 text-2xl font-bold">Forgot your password?</h1>
      <ForgotForm />
    </main>
  );
}
