import type { MetadataRoute } from "next";
import { appUrl } from "@/lib/email/send";

/** Search engines may read the shop, never the account, cart, checkout, order, admin or API pages. */
export const dynamic = "force-dynamic"; // reads APP_URL when asked, not when built

export default function robots(): MetadataRoute.Robots {
  const base = appUrl();
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/admin", "/api/", "/account", "/cart", "/checkout", "/order/", "/login", "/register", "/forgot-password", "/reset-password", "/wishlist", "/search"] }],
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
