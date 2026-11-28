import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import CheckoutForm from "@/components/shop/CheckoutForm";
import { listAddresses, getAccount } from "@/lib/account/service";
import { SESSION_COOKIE, validateSession } from "@/lib/auth/sessions";
import { CART_COOKIE, findCartId, mergeGuestCart, priceCart } from "@/lib/cart/service";
import { totalsFor } from "@/lib/checkout/quote";
import { getNotifyConfig } from "@/lib/notifications/config";
import { getStorefrontConfig } from "@/lib/storefront-config";
import { getBankDetails, getPaymentOptions, getShippingConfig } from "@/lib/store-config";

export const metadata = { title: "Checkout", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function CheckoutPage() {
  const jar = await cookies();
  const user = await validateSession(jar.get(SESSION_COOKIE)?.value);
  if (user && user.role !== "CUSTOMER") redirect("/admin/products");
  const guest = jar.get(CART_COOKIE)?.value;
  if (user && guest) await mergeGuestCart(user.id, guest);
  const cartId = user ? await findCartId({ userId: user.id }) : guest ? await findCartId({ guestToken: guest }) : null;
  const [cart, cfg, ship, options, bank] = await Promise.all([priceCart(cartId), getStorefrontConfig(), getShippingConfig(), getPaymentOptions(), getBankDetails()]);

  const shell = (body: React.ReactNode) => (<main className="mx-auto max-w-5xl p-4"><h1 className="mb-4 text-2xl font-bold">Checkout</h1>{body}</main>);
  const box = (msg: React.ReactNode) => shell(<div className="rounded-xl border border-line bg-white p-6">{msg}</div>);

  if (!user && !cfg.features.guestCheckout) return box(<p>Please <Link href="/login" className="font-semibold underline">sign in</Link> or <Link href="/register" className="font-semibold underline">create an account</Link> to place an order. Your cart will be kept.</p>);
  if (cart.lines.length === 0) return box(<p>Your cart is empty. <Link href="/" className="font-semibold underline">Continue shopping</Link></p>);
  if (cart.hasIssues) return box(<p>Some items in your cart need attention. <Link href="/cart" className="font-semibold underline">Back to cart</Link></p>);

  const [acct, addrs] = user ? await Promise.all([getAccount(user.id), listAddresses(user.id)]) : [null, []];
  return shell(
    <CheckoutForm
      lines={cart.lines.map((l) => ({ key: l.variantId, name: l.productName, label: l.variantLabel, qty: l.quantity, unit: l.unitPrice, total: l.lineTotal }))}
      subtotal={cart.subtotal}
      rates={{ flatRate: ship.flatRate, freeThreshold: ship.freeThreshold, provinceRates: ship.provinceRates }}
      options={options}
      bank={bank}
      whatsappAvailable={(await getNotifyConfig()).whatsapp.enabled}
      signedIn={Boolean(user)}
      account={acct ? { name: acct.name, email: acct.email ?? "", mobile: acct.mobile ?? "" } : null}
      addresses={addrs.map((a) => ({ id: a.id, recipientName: a.recipientName, mobile: a.mobile, province: a.province, city: a.city, area: a.area, line1: a.line1, postalCode: a.postalCode ?? "", isDefault: a.isDefault }))}
    />,
  );
}
