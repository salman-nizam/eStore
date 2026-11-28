import { z } from "zod";
import { userRoute, parseJson } from "@/lib/account/route";
import { addressSchema } from "@/lib/account/schemas";
import { deleteAddress, updateAddress } from "@/lib/account/service";
import { json } from "@/lib/http";

type P = { params: Promise<{ id: string }> };
const uuid = z.string().uuid();

export const PUT = (req: Request, { params }: P) =>
  userRoute(req, async (u) => {
    const id = uuid.safeParse((await params).id);
    if (!id.success) return json({ error: "Address not found" }, 404);
    const body = await parseJson(req, addressSchema);
    if (body instanceof Response) return body;
    return json({ address: await updateAddress(u.id, id.data, body) });
  });

export const DELETE = (req: Request, { params }: P) =>
  userRoute(req, async (u) => {
    const id = uuid.safeParse((await params).id);
    if (!id.success) return json({ error: "Address not found" }, 404);
    await deleteAddress(u.id, id.data);
    return json({ ok: true });
  });
