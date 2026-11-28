import NotificationSettingsForm from "@/components/admin/NotificationSettingsForm";
import { requirePageUser } from "@/lib/auth/page-guard";
import { appUrl } from "@/lib/email/send";
import { getNotifyConfig, secretsPresent } from "@/lib/notifications/config";

export const dynamic = "force-dynamic";
export const metadata = { title: "Notifications" };

export default async function AdminNotifications() {
  await requirePageUser(["OWNER"]);
  const [config, secrets] = await Promise.all([getNotifyConfig(), secretsPresent()]);
  return (
    <main>
      <h1 className="mb-1 text-2xl font-bold">Notifications</h1>
      <p className="mb-4 text-muted">Email and WhatsApp messages to customers and alerts to you. Passwords and tokens you enter here are stored encrypted and are never shown again.</p>
      <NotificationSettingsForm initial={{ config, secrets, webhookUrl: `${appUrl()}/api/webhooks/whatsapp` }} />
    </main>
  );
}
