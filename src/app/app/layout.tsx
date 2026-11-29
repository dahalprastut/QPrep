import Link from "next/link";
import { Bell, Flame, Home, Settings, Snowflake } from "lucide-react";
import { requireUser } from "@/server/auth";
import { db } from "@/server/db";
import { ensureFresh } from "@/server/services/plan";
import { tick } from "@/server/services/notify";
import { timeTravelEnabled } from "@/server/clock";
import { levelInfo } from "@/server/engine/gamification";
import { Logo } from "@/components/ui";
import { TimeBanner } from "@/components/time-banner";
import { PwaSetup } from "@/components/pwa";
import { aiStatus } from "@/server/llm/gateway";
import { CreditMeter } from "@/components/ai-settings";

// Server actions on these pages can call the AI model and start build steps (Vercel Hobby allows up to 300 s).
export const maxDuration = 300;

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  let user = await requireUser();
  user = await ensureFresh(user);
  await tick(user).catch(() => null);
  const unread = await db.notification.count({ where: { userId: user.id, readAt: null } });
  const lvl = levelInfo(user.xp);
  const ai = await aiStatus(user.id);
  return (
    <div className="flex min-h-dvh flex-col">
      {timeTravelEnabled() && user.timeOffsetMin > 0 && <TimeBanner days={Math.round((user.timeOffsetMin / 1440) * 10) / 10} />}
      <header className="sticky top-0 z-30 border-b border-line bg-bg/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-2 px-4">
          <Link href="/app" aria-label="QPrep home"><Logo size={26} /></Link>
          <div className="flex items-center gap-1.5 sm:gap-2.5">
            <span className={`chip ${user.currentStreak > 0 ? "bg-streak-soft text-streak" : ""}`} title={`${user.currentStreak}-day streak`}>
              <Flame size={14} aria-hidden /> {user.currentStreak}<span className="sr-only"> day streak</span>
            </span>
            {user.streakFreezes > 0 && (
              <span className="chip bg-accent-soft text-accent" title="Streak freezes: each one protects your streak on a missed day">
                <Snowflake size={13} aria-hidden /> {user.streakFreezes}<span className="sr-only"> streak freezes</span>
              </span>
            )}
            <span className="chip bg-gold-soft text-gold" title={`${user.xp} XP · ${lvl.into}/${lvl.span} to level ${lvl.level + 1}`}>
              ⭐ Lv {lvl.level}<span className="hidden sm:inline"> · {user.xp} XP</span>
            </span>
            <Link href="/app/inbox" className="relative grid h-10 w-10 place-items-center rounded-xl hover:bg-card2" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}>
              <Bell size={20} />
              {unread > 0 && <span className="absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-danger px-1 text-[10px] font-bold text-white">{unread}</span>}
            </Link>
            <Link href="/app/settings" className="hidden h-10 w-10 place-items-center rounded-xl hover:bg-card2 sm:grid" aria-label="Settings"><Settings size={20} /></Link>
          </div>
        </div>
        {/* Free AI credit: always in view, one slim row that fits a phone. Tapping it opens the key settings. */}
        {ai.mode === "free" && (
          <Link href="/app/settings#ai" className="block border-t border-line hover:bg-card2" aria-label="Free AI credit. Open AI settings">
            <div className="mx-auto max-w-5xl px-4 py-1.5"><CreditMeter spent={ai.spent} limit={ai.limit} compact /></div>
          </Link>
        )}
        {ai.mode === "exhausted" && (
          <Link href="/app/settings#ai" className="block border-t border-line bg-danger-soft text-danger">
            <div className="mx-auto max-w-5xl px-4 py-1.5 text-xs font-bold">{ai.reason === "user" ? "Your free AI credits have run out." : "Free AI credits are not available right now."} <span className="underline">Add your own API key</span></div>
          </Link>
        )}
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-28 pt-5 sm:pb-12">{children}</main>
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-card/95 backdrop-blur sm:hidden" style={{ paddingBottom: "env(safe-area-inset-bottom)" }} aria-label="Main">
        <div className="mx-auto grid max-w-md grid-cols-3">
          {[{ href: "/app", label: "Quests", Icon: Home }, { href: "/app/inbox", label: "Inbox", Icon: Bell }, { href: "/app/settings", label: "Me", Icon: Settings }].map(({ href, label, Icon }) => (
            <Link key={href} href={href} className="flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-bold text-muted">
              <Icon size={20} aria-hidden />{label}
            </Link>
          ))}
        </div>
      </nav>
      <PwaSetup />
    </div>
  );
}
