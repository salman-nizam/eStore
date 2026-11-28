import { userRoute, parseJson } from "@/lib/account/route";
import { addressSchema } from "@/lib/account/schemas";
import { createAddress, listAddresses } from "@/lib/account/service";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

export const GET = (req: Request) => userRoute(req, async (u) => json({ addresses: await listAddresses(u.id) }));

export const POST = (req: Request) =>
  userRoute(req, async (u) => {
    const body = await parseJson(req, addressSchema);
    if (body instanceof Response) return body;
    return json({ address: await createAddress(u.id, body) }, 201);
  });
