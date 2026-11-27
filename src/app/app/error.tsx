"use client";

export default function AppError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="card mx-auto max-w-md p-8 text-center">
      <div className="text-5xl" aria-hidden>🌧️</div>
      <h1 className="display mt-2 text-2xl font-semibold">Something went wrong</h1>
      <p className="mt-1 text-muted">Your progress is safe. Try again, or head back to your quests.</p>
      <div className="mt-4 flex justify-center gap-2">
        <button className="btn btn-primary" onClick={reset}>Try again</button>
        <a className="btn btn-ghost" href="/app">My quests</a>
      </div>
    </div>
  );
}
