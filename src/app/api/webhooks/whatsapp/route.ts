import { captureError } from "@/lib/error-log";
import { getSecrets } from "@/lib/notifications/config";
import { handleWhatsAppWebhook } from "@/lib/notifications/whatsapp-webhook";

export const dynamic = "force-dynamic";

/** Meta's one-time check when you register the webhook: echo the challenge if the verify token matches. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const token = (await getSecrets()).waVerifyToken;
  if (token && q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === token) return new Response(q.get("hub.challenge") ?? "", { status: 200 });
  return new Response("Forbidden", { status: 403 });
}

export async function POST(req: Request) {
  const raw = await req.text();
  let status: number;
  try { status = await handleWhatsAppWebhook(raw, req.headers.get("x-hub-signature-256")); } catch (e) { await captureError(e, { source: "webhook", route: "/api/webhooks/whatsapp", method: "POST" }); status = 500; }
  return new Response(status === 200 ? "ok" : "error", { status });
}
