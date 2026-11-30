"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** A row of tabs that scrolls sideways on small screens and keeps the current tab in view. */
export function TabScroller({ children, label }: { children: ReactNode; label: string }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = ref.current;
    const current = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !current) return;
    const left = current.offsetLeft - (nav.clientWidth - current.offsetWidth) / 2;
    nav.scrollTo({ left: Math.max(0, left) });
  });
  return (
    <nav ref={ref} className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label={label}>
      {children}
    </nav>
  );
}
