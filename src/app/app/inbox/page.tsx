import Link from "next/link";
import { requireUser } from "@/server/auth";
import { db } from "@/server/db";
import { markReadAction } from "@/app/actions";
import { Empty } from "@/components/ui";

export const metadata = { title: "Inbox" };

export default async function Inbox() {
  const user = await requireUser();
  const list = await db.notification.findMany({ where: { userId: user.id }, orderBy: { sentAt: "desc" }, take: 50 });
  const unread = list.filter((n) => !n.readAt).length;
  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-3 flex items-center justify-between">
        <h1 className="display text-2xl font-semibold">Inbox</h1>
        {unread > 0 && <form action={markReadAction}><button className="btn btn-ghost btn-sm">Mark all read</button></form>}
      </div>
      {list.length ? (
        <ul className="space-y-2">
          {list.map((n) => (
            <li key={n.id}>
              <Link href={n.url} className={`card block p-4 ${n.readAt ? "opacity-70" : "border-primary"}`}>
                <div className="flex items-start justify-between gap-2">
                  <p className="font-extrabold">{n.title}</p>
                  {!n.readAt && <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-primary" aria-label="unread" />}
                </div>
                <p className="text-sm text-muted">{n.body}</p>
                <p className="mt-1 text-xs text-muted">{n.sentAt.toLocaleString("en-US", { timeZone: user.timezone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</p>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Empty emoji="📭" title="No notifications yet">Reminders to study and to water your garden will show up here — and as push notifications if you turn them on in Settings.</Empty>
      )}
    </div>
  );
}
