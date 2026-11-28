import { adminRoute } from "@/lib/admin/route";
import { ServiceError } from "@/lib/errors";
import { json } from "@/lib/http";
import { hit } from "@/lib/rate-limit";
import { MAX_UPLOAD_BYTES, saveImage } from "@/lib/uploads";

export const dynamic = "force-dynamic";

/** One image per request (multipart field "file"). Needs permission to add or edit products. */
export const POST = (req: Request) =>
  adminRoute(req, async ({ user }) => {
    const rl = await hit(`upload:${user.id}`, 100, 3600);
    if (!rl.allowed) throw new ServiceError(429, "Too many uploads. Try again later.");
    const len = Number(req.headers.get("content-length") ?? 0);
    if (len > MAX_UPLOAD_BYTES + 100_000) throw new ServiceError(413, "The image is larger than 5 MB");
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) throw new ServiceError(400, "Choose an image file");
    if (file.size > MAX_UPLOAD_BYTES) throw new ServiceError(413, "The image is larger than 5 MB");
    return json({ url: await saveImage(Buffer.from(await file.arrayBuffer())) }, 201);
  }, ["OWNER", "STAFF"], ["products.create", "products.edit"]);
