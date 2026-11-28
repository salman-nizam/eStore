import ContactForm from "@/components/account/ContactForm";
import { requirePageUser } from "@/lib/auth/page-guard";
import { getAccount } from "@/lib/account/service";

export const metadata = { title: "Contact details" };

export default async function ContactPage() {
  const u = await requirePageUser();
  const acct = await getAccount(u.id);
  return (<main><h1 className="mb-4 text-2xl font-bold">Contact details</h1><ContactForm email={acct?.email ?? ""} mobile={acct?.mobile ?? ""} /></main>);
}
