import RetryButton from "@/components/admin/RetryButton";
import { formatWhen } from "@/components/shop/OrderDetail";
import { requirePageUser } from "@/lib/auth/page-guard";
import { EVENTS, type EventKey } from "@/lib/notifications/events";
import { listNotifications } from "@/lib/notifications/outbox";

export const dynamic = "force-dynamic";
export const metadata = { title: "Notification log" };

const mask = (s: string) => (s.includes("@") ? s.replace(/^(.).*(@.*)$/, "$1***$2") : s.replace(/^(\d{4})\d+(\d{2})$/, "$1***$2"));

export default async function NotificationLog() {
  await requirePageUser(["OWNER"]);
  const rows = await listNotifications(100);
  const bad = rows.filter((r) => r.status === "FAILED" || r.status === "SKIPPED").length;
  return (
    <main>
      <h1 className="mb-1 text-2xl font-bold">Notification log</h1>
      <p className="mb-4 text-muted">The last 100 messages. Failed messages are retried automatically a few times; you can retry the rest here.</p>
      {bad > 0 && <div className="mb-4"><RetryButton count={bad} /></div>}
      {rows.length === 0 ? <p className="rounded-xl border border-line bg-white p-6">Nothing sent yet.</p> : (
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface"><tr><th className="p-3">When</th><th className="p-3">Message</th><th className="p-3">Channel</th><th className="p-3">To</th><th className="p-3">Status</th><th className="p-3">Detail</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-line align-top">
                  <td className="p-3">{formatWhen(r.createdAt)}</td>
                  <td className="p-3">{EVENTS[r.template as EventKey]?.label ?? r.template}</td>
                  <td className="p-3">{r.channel === "EMAIL" ? "Email" : "WhatsApp"}</td>
                  <td className="p-3">{mask(r.recipient)}</td>
                  <td className="p-3 font-medium">{r.status === "PENDING" && r.attempts > 0 ? `Retrying (${r.attempts})` : r.status.charAt(0) + r.status.slice(1).toLowerCase()}</td>
                  <td className="p-3 text-muted">{r.lastError ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
