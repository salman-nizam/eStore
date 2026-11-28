import { readImage } from "@/lib/uploads";

export const dynamic = "force-dynamic";

/** Serves uploaded product images. Names are random, so a long cache lifetime is safe. */
export async function GET(_req: Request, ctx: { params: Promise<{ name: string }> }) {
  const img = await readImage((await ctx.params).name);
  if (!img) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(img.data), {
    headers: { "Content-Type": img.type, "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'" },
  });
}
