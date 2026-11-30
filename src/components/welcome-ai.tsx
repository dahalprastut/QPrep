"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Sparkles } from "lucide-react";
import type { AiStatus } from "@/lib/ai-providers";
import { AiSettings } from "./ai-settings";

/** First stop after signing up: connect an AI model with your own key, or skip and use offline mode. */
export function WelcomeAi({ name, status }: { name: string; status: AiStatus }) {
  const [saved, setSaved] = useState<string | null>(status.mode === "own" ? `Connected: ${status.label}, using ${status.model}.` : null);
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="card p-5 sm:p-6">
        <p className="text-sm font-bold text-primary-text">Welcome, {name.split(" ")[0]} 👋</p>
        <h1 className="display mt-1 text-2xl font-semibold">Connect your AI model</h1>
        <p className="mt-1 text-muted">QPrep uses an AI model to read your material, write your questions and study guides, tutor you, and check the explanations you write from memory. Use your own key from any of these providers: you choose the model and pay the provider directly, usually a few cents per book.</p>
        <ul className="mt-3 space-y-1 text-sm text-muted">
          <li>🔒 Your key is stored encrypted and is only used for your own requests.</li>
          <li>🔁 You can change or remove it any time in Settings → AI model.</li>
          <li>🧭 No key yet? You can skip this: the demo book and basic offline questions still work.</li>
        </ul>
      </div>
      <AiSettings status={status} onSaved={setSaved} heading={false} />
      {saved && <p role="status" className="rounded-xl bg-success-soft px-4 py-3 text-sm font-bold text-success">{saved}</p>}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
        <Link href="/app" className="btn btn-ghost">{saved ? "Go to my quests" : "Skip for now"}</Link>
        {saved && <Link href="/app/topics/new" className="btn btn-primary"><Sparkles size={16} /> Create my first quest <ArrowRight size={16} /></Link>}
      </div>
    </div>
  );
}
