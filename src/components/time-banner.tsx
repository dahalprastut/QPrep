"use client";
import { useTransition } from "react";
import { timeTravelAction } from "@/app/actions";

export function TimeBanner({ days }: { days: number }) {
  const [pending, start] = useTransition();
  return (
    <div className="bg-gold-soft px-4 py-1.5 text-center text-xs font-bold text-gold">
      🕰 Time machine: you are {days} {days === 1 ? "day" : "days"} in the future.{" "}
      <button className="inline-flex min-h-8 items-center px-1 underline" disabled={pending} onClick={() => start(() => timeTravelAction({ reset: true }))}>Back to now</button>
    </div>
  );
}
