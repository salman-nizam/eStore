import Link from "next/link";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import CancelOrderButton from "@/components/shop/CancelOrderButton";
import OrderDetail, { statusLabel } from "@/components/shop/OrderDetail";
import { SESSION_COOKIE, validateSession } from "@/lib/auth/sessions";
import { getOrderFor } from "@/lib/checkout/service";
import { formatPKR } from "@/lib/format";
import { getBankDetails } from "@/lib/store-config";
import CancelReturnButton from "@/components/shop/CancelReturnButton";
import ReturnList from "@/components/shop/ReturnList";
import ReturnRequestForm from "@/components/shop/ReturnRequestForm";
import { returnOptions, returnsForOrder } from "@/lib/returns/service";
import { getReturnContact } from "@/lib/store-contact";

export const metadata = { title: "Your order", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function OrderPage({ params, searchParams }: { params: Promise<{ orderNumber: string }>; searchParams: Promise<{ k?: string }> }) {
  const [{ orderNumber }, { k }] = await Promise.all([params, searchParams]);
  const user = await validateSession((await cookies()).get(SESSION_COOKIE)?.value);
  const data = await getOrderFor(orderNumber, { user, key: k ?? null });
  if (!data) notFound();
  const o = data.order;
  const [opts, returns, contact] = await Promise.all([returnOptions(o.id), returnsForOrder(o.id), getReturnContact()]);
  const a = contact?.address;
  const bank = o.paymentMethod === "BANK_TRANSFER" && o.status === "PENDING" ? await getBankDetails() : null;
  return (
    <main className="mx-auto max-w-5xl p-4">
      <h1 className="text-2xl font-bold">Order {o.orderNumber}</h1>
      <p className="mb-4 text-muted">Status: <b>{statusLabel(o.status)}</b>{o.status === "PENDING" && " · thank you, we have received your order."}</p>
      {bank && o.paymentStatus === "PENDING" && (
        <section className="mb-4 rounded-xl border border-amber bg-white p-4">
          <h2 className="mb-1 text-lg font-bold">Pay by bank transfer: {formatPKR(o.total)}</h2>
          <p className="text-sm">Bank: <b>{bank.bankName}</b> · Title: <b>{bank.accountTitle}</b> · Account: <b>{bank.accountNumber}</b>{bank.iban && <> · IBAN: <b>{bank.iban}</b></>}</p>
          <p className="text-sm">Payment reference: <b>{o.orderNumber}</b></p>
          {bank.instructions && <p className="mt-1 text-sm">{bank.instructions}</p>}
          <p className="mt-1 text-sm text-muted">We dispatch after the payment is verified.</p>
        </section>
      )}
      {!user && <p className="mb-4 rounded-lg bg-surface p-3 text-sm">Keep this page&apos;s link to come back to your order. It is private to you.</p>}
      <OrderDetail data={data} receipts={Boolean(user)} />
      {opts?.delivered && (
        <div className="mt-6 space-y-4">
          <ReturnList returns={returns} receipts={Boolean(user)} renderActions={(r) => (
            <>
              {r.status === "APPROVED" && (
                <div className="rounded-lg bg-surface p-3 text-sm">
                  <b>Your return is approved.</b> Please send the items to:{" "}
                  {a ? <>{a.recipientName}, {a.line1}, {a.area}, {a.city}, {a.province}{a.postalCode ? ` ${a.postalCode}` : ""} · Phone {a.mobile}</> : "the address the store will share with you"}. Return shipping is at your cost. Quote {`RT-${r.number}`} on the parcel. Your refund is paid within 7 working days after we receive and verify the items.
                </div>
              )}
              {(r.status === "REQUESTED" || r.status === "APPROVED") && <CancelReturnButton orderNumber={o.orderNumber} returnId={r.id} keyParam={k ?? null} />}
            </>
          )} />
          {opts.open
            ? <ReturnRequestForm orderNumber={o.orderNumber} keyParam={k ?? null} items={opts.items} staff={false} />
            : opts.used ? <p className="rounded-lg bg-surface p-3 text-sm">A return has already been requested for this order. Each order can be returned only once. Please contact the store if you need more help.</p>
            : <p className="rounded-lg bg-surface p-3 text-sm">The {opts.windowDays}-day return window for this order has closed. Please contact the store if you have a problem.</p>}
          {opts.open && opts.deadline && <p className="text-sm text-muted">You can ask for a return until {opts.deadline.toLocaleDateString("en-PK", { dateStyle: "medium" })}. <Link href="/returns" className="underline">Return Policy</Link></p>}
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        {o.status === "PENDING" && o.paymentStatus !== "PAID" && <CancelOrderButton orderNumber={o.orderNumber} keyParam={k ?? null} />}
        {user && <Link href="/account/orders" className="font-semibold underline">All my orders</Link>}
        <Link href="/" className="font-semibold underline">Continue shopping</Link>
      </div>
    </main>
  );
}
