import { userRoute, parseJson } from "@/lib/account/route";
import { contactSchema } from "@/lib/account/schemas";
import { updateContact } from "@/lib/account/service";
import { json } from "@/lib/http";

export const PUT = (req: Request) =>
  userRoute(req, async (u) => {
    const body = await parseJson(req, contactSchema);
    if (body instanceof Response) return body;
    return json(await updateContact(u.id, body));
  });
