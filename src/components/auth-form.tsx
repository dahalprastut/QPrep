"use client";

import { useActionState, useEffect, useRef } from "react";
import Link from "next/link";
import { loginAction, signupAction } from "@/app/actions";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const [state, action, pending] = useActionState(mode === "login" ? loginAction : signupAction, undefined);
  const tzRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (tzRef.current) tzRef.current.value = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  }, []);
  return (
    <form action={action} className="space-y-4">
      <input ref={tzRef} type="hidden" name="timezone" defaultValue="UTC" />
      {mode === "signup" && (
        <div>
          <label className="label" htmlFor="name">Your name</label>
          <input className="input" id="name" name="name" autoComplete="name" required placeholder="Alex" />
        </div>
      )}
      <div>
        <label className="label" htmlFor="email">Email</label>
        <input className="input" id="email" name="email" type="email" autoComplete="email" required placeholder="you@example.com" />
      </div>
      <div>
        <label className="label" htmlFor="password">Password</label>
        <input className="input" id="password" name="password" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} required minLength={mode === "signup" ? 8 : 1} placeholder={mode === "signup" ? "At least 8 characters" : ""} />
      </div>
      {state?.error && <p role="alert" className="rounded-xl bg-danger-soft text-danger px-3 py-2 text-sm font-semibold">{state.error}</p>}
      <button className="btn btn-primary btn-lg w-full" disabled={pending}>{pending ? "One moment…" : mode === "login" ? "Log in" : "Create my account"}</button>
      <p className="text-center text-sm text-muted">
        {mode === "login" ? (<>New here? <Link className="font-bold text-primary-text" href="/signup">Create an account</Link></>) : (<>Already have an account? <Link className="font-bold text-primary-text" href="/login">Log in</Link></>)}
      </p>
    </form>
  );
}
