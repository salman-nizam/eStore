import { userRoute, parseJson } from "@/lib/account/route";
import { profileSchema } from "@/lib/account/schemas";
import { getAccount, updateName } from "@/lib/account/service";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

export const GET = (req: Request) => userRoute(req, async (u) => json({ account: await getAccount(u.id) }));

export const PATCH = (req: Request) =>
  userRoute(req, async (u) => {
    const body = await parseJson(req, profileSchema);
    if (body instanceof Response) return body;
    await updateName(u.id, body.name);
    return json({ ok: true });
  });
