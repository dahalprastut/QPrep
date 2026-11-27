import Link from "next/link";

export default function NotFound() {
  return (
    <main className="grid flex-1 place-items-center p-6 text-center">
      <div>
        <div className="text-6xl" aria-hidden>🧭</div>
        <h1 className="display mt-2 text-3xl font-semibold">This page wandered off</h1>
        <p className="mt-1 text-muted">Let&apos;s get you back on the path.</p>
        <Link href="/app" className="btn btn-primary mt-4">Go to my quests</Link>
      </div>
    </main>
  );
}
