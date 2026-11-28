import { adminRoute } from "@/lib/admin/route";
import { ServiceError } from "@/lib/errors";
import { json } from "@/lib/http";
import { hit } from "@/lib/rate-limit";
import { RECEIPT_DIR } from "@/lib/receipts";
import { MAX_UPLOAD_BYTES, saveImage } from "@/lib/uploads";

export const dynamic = "force-dynamic";

/** One receipt image per request (multipart field "file"). For staff who verify payments or record refunds. */
export const POST = (req: Request) =>
  adminRoute(req, async ({ user }) => {
    const rl = await hit(`receipt:${user.id}`, 100, 3600);
    if (!rl.allowed) throw new ServiceError(429, "Too many uploads. Try again later.");
    const len = Number(req.headers.get("content-length") ?? 0);
    if (len > MAX_UPLOAD_BYTES + 100_000) throw new ServiceError(413, "The image is larger than 5 MB");
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) throw new ServiceError(400, "Choose an image file");
    if (file.size > MAX_UPLOAD_BYTES) throw new ServiceError(413, "The image is larger than 5 MB");
    return json({ file: await saveImage(Buffer.from(await file.arrayBuffer()), RECEIPT_DIR) }, 201);
  }, ["OWNER", "STAFF"], ["payments.verify", "refunds.record"]);
