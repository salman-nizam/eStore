import PasswordForm from "@/components/account/PasswordForm";

export const metadata = { title: "Change password" };

export default function PasswordPage() {
  return (<main><h1 className="mb-4 text-2xl font-bold">Change password</h1><PasswordForm /></main>);
}
