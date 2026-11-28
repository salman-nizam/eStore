import { adminRoute } from "@/lib/admin/route";
import { ServiceError } from "@/lib/errors";
import { json } from "@/lib/http";
import { alertRecipient, safeMessage, sendErrorEmail } from "@/lib/error-log";
import { hit } from "@/lib/rate-limit";

/** Owner only: sends a clearly marked TEST alert so the Owner can confirm the address and email setup work. */
export const POST = (req: Request) =>
  adminRoute(req, async ({ user }) => {
    if (!(await hit(`error-test:${user.id}`, 5, 3600)).allowed) throw new ServiceError(429, "Too many test emails. Try again later.");
    const to = await alertRecipient();
    if (!to) throw new ServiceError(400, "No email to send to. Set 'Your email for alerts' in Notifications.");
    try {
      await sendErrorEmail(to, { id: "test", name: "TestError", message: "This is only a test", source: "api", route: "/example", method: "GET", count: 1, stack: null }, true);
    } catch (e) {
      throw new ServiceError(502, `Could not send: ${safeMessage(e)}`);
    }
    return json({ ok: true, to });
  }, ["OWNER"]);
