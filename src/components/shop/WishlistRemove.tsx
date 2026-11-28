"use client";

import { useRouter } from "next/navigation";

export default function WishlistRemove({ productId }: { productId: string }) {
  const router = useRouter();
  return (
    <button type="button" className="mt-1 min-h-11 w-full rounded-lg border border-line bg-white text-sm" onClick={async () => { await fetch(`/api/wishlist/${productId}`, { method: "DELETE" }); router.refresh(); }}>Remove</button>
  );
}
