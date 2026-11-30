"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, Home, Settings } from "lucide-react";

const ITEMS = [
  { href: "/app", label: "Quests", Icon: Home, match: (p: string) => p === "/app" || p.startsWith("/app/topics") },
  { href: "/app/inbox", label: "Inbox", Icon: Bell, match: (p: string) => p.startsWith("/app/inbox") },
  { href: "/app/settings", label: "Me", Icon: Settings, match: (p: string) => p.startsWith("/app/settings") || p.startsWith("/app/welcome") },
];

/** Phone navigation bar. The current section is highlighted; Inbox shows the unread count. */
export function BottomNav({ unread }: { unread: number }) {
  const path = usePathname() ?? "";
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-card/95 backdrop-blur sm:hidden" style={{ paddingBottom: "env(safe-area-inset-bottom)" }} aria-label="Main">
      <div className="mx-auto grid max-w-md grid-cols-3">
        {ITEMS.map(({ href, label, Icon, match }) => {
          const on = match(path);
          return (
            <Link key={href} href={href} aria-current={on ? "page" : undefined} className={`relative flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-bold ${on ? "text-primary-text" : "text-muted"}`}>
              <span className={`grid h-7 w-12 place-items-center rounded-full transition-colors ${on ? "bg-primary-soft" : ""}`}>
                <Icon size={20} aria-hidden />
              </span>
              {label}
              {href === "/app/inbox" && unread > 0 && <span className="absolute right-[calc(50%-1.6rem)] top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-danger px-1 text-[10px] font-bold text-white">{unread}<span className="sr-only"> unread</span></span>}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
