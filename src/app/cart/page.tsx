import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import CartView from "@/components/shop/CartView";
import { SESSION_COOKIE, validateSession } from "@/lib/auth/sessions";
import { CART_COOKIE, findCartId, priceCart } from "@/lib/cart/service";

export const metadata = { title: "Your cart", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function CartPage() {
  const jar = await cookies();
  const user = await validateSession(jar.get(SESSION_COOKIE)?.value);
  if (user && user.role !== "CUSTOMER") redirect("/admin/products");
  const guest = jar.get(CART_COOKIE)?.value;
  const cartId = user ? await findCartId({ userId: user.id }) : guest ? await findCartId({ guestToken: guest }) : null;
  return (
    <main className="mx-auto max-w-5xl p-4">
      <h1 className="mb-4 text-2xl font-bold">Your cart</h1>
      <CartView cart={await priceCart(cartId)} />
    </main>
  );
}
