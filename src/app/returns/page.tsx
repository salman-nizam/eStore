import { getReturnContact } from "@/lib/store-contact";
import { getReturnsConfig } from "@/lib/store-config";
import { getSetting } from "@/lib/settings";

export const metadata = { title: "Return Policy" };
export const dynamic = "force-dynamic";

export default async function ReturnsPage() {
  const [contact, store, cfg] = await Promise.all([getReturnContact(), getSetting("store.name", "Lighting Store"), getReturnsConfig()]);
  const a = contact?.address;
  return (
    <main className="mx-auto max-w-2xl space-y-6 p-4">
      <h1 className="text-2xl font-bold">Return Policy</h1>
      <section className="space-y-2">
        <p>If an item arrives defective or is not what you ordered, ask for a return within {cfg.windowDays} days of delivery. Open your order and choose &ldquo;Request a return&rdquo;, or contact us. We prefer to send a replacement, and refund you if a replacement is not available.</p>
        <p>Please wait for our approval before sending anything back.</p>
        <p><b>Return shipping is paid by the customer.</b> Once we receive the items and verify them, your payment is returned within 7 working days (Monday to Friday).</p>
      </section>
      <section aria-labelledby="ret" className="rounded-xl border border-line bg-white p-4">
        <h2 id="ret" className="mb-2 text-lg font-bold">Send returned parcels to</h2>
        {a ? (
          <address className="not-italic">
            <p className="font-semibold">{store}</p>
            <p>{a.recipientName}</p>
            <p>{a.line1}, {a.area}</p>
            <p>{a.city}, {a.province}{a.postalCode ? ` ${a.postalCode}` : ""}</p>
            <p>Phone: {a.mobile}</p>
          </address>
        ) : <p className="text-muted">The return address is shared when you contact us about a return.</p>}
        {(contact?.email || contact?.mobile) && (
          <p className="mt-3 text-sm text-muted">Contact: {[contact.mobile, contact.email].filter(Boolean).join(" · ")}</p>
        )}
      </section>
    </main>
  );
}
