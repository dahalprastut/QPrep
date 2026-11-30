import Link from "next/link";
import { getUser } from "@/server/auth";
import { Logo } from "@/components/ui";
import { Plant, HUES } from "@/components/plant";

function Curve() {
  // Forgetting curve with and without spaced reviews.
  const decay = (t: number, s: number) => Math.pow(1 + (0.9 ** (-1 / 0.1542) - 1) * (t / s), -0.1542);
  const W = 520, H = 200;
  const x = (d: number) => 30 + (d / 30) * (W - 50);
  const y = (r: number) => 16 + (1 - (r - 0.35) / 0.65) * (H - 50);
  let plain = "";
  for (let d = 0; d <= 30; d += 0.5) plain += `${d ? "L" : "M"}${x(d).toFixed(1)} ${y(Math.max(0.35, decay(d, 1.2))).toFixed(1)}`;
  const reviews = [0, 1, 4, 11, 25];
  const stab = [1.2, 3.5, 10, 28, 70];
  let spaced = "";
  for (let i = 0; i < reviews.length; i++) {
    const end = reviews[i + 1] ?? 30;
    for (let d = reviews[i]; d <= end; d += 0.5) spaced += `${spaced ? "L" : "M"}${x(d).toFixed(1)} ${y(decay(d - reviews[i], stab[i])).toFixed(1)}`;
    if (i < reviews.length - 1) spaced += `L${x(end).toFixed(1)} ${y(1).toFixed(1)}`;
  }
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Chart: without reviews memory fades within days; with a few spaced reviews it stays high for a month">
      <line x1="30" y1={H - 34} x2={W - 10} y2={H - 34} stroke="var(--line)" strokeWidth="1.5" />
      <path d={plain} fill="none" stroke="var(--danger)" strokeWidth="2.5" strokeDasharray="5 5" />
      <path d={spaced} fill="none" stroke="var(--primary)" strokeWidth="3" strokeLinejoin="round" />
      {reviews.slice(1).map((d) => (
        <g key={d}>
          <circle cx={x(d)} cy={y(1)} r="5" fill="var(--accent)" />
          <text x={x(d)} y={H - 16} textAnchor="middle" fontSize="11" fill="var(--muted)">day {d}</text>
        </g>
      ))}
      <text x={x(29)} y={y(0.93) - 12} textAnchor="end" fontSize="12" fontWeight="700" fill="var(--primary)">with QPrep reviews</text>
      <text x={x(29)} y={y(0.43)} textAnchor="end" fontSize="12" fontWeight="700" fill="var(--danger)">study once, never revisit</text>
    </svg>
  );
}

export default async function Landing() {
  const user = await getUser();
  const steps = [
    { emoji: "🧭", title: "Find your starting point", body: "A short adaptive skill check (16–30 questions) finds what you already know, your gaps, and what you were sure about but had wrong." },
    { emoji: "🗺️", title: "Get a plan that fits your life", body: "Tell us your deadline and how many minutes you have each day. Miss a day? The plan quietly re-flows — no guilt." },
    { emoji: "🌱", title: "Remember it for good", body: "Every idea you learn comes back as a 2-minute quiz at just the right moment — after about 1, 3, 7, 14 and 30 days — so it sticks." },
  ];
  return (
    <main className="flex-1">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-4 py-5">
        <Logo />
        <nav className="flex items-center gap-2">
          {user ? (
            <Link href="/app" className="btn btn-primary btn-sm">Open my quests</Link>
          ) : (
            <>
              <Link href="/login" className="btn btn-ghost btn-sm">Log in</Link>
              <Link href="/signup" className="btn btn-primary btn-sm">Get started</Link>
            </>
          )}
        </nav>
      </header>
      <section className="mx-auto grid max-w-5xl items-center gap-10 px-4 pb-14 pt-8 md:grid-cols-2 md:pt-16 [&>*]:min-w-0">
        <div>
          <span className="chip bg-primary-soft text-primary-text">Built on learning science</span>
          <h1 className="display mt-4 text-4xl font-semibold leading-tight sm:text-5xl">Learn anything.<br />Remember it for good.</h1>
          <p className="mt-4 text-lg text-muted">Upload a book or name a subject. QPrep checks what you know, builds a daily quest around your schedule, and brings each idea back right before you would forget it.</p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href={user ? "/app" : "/signup"} className="btn btn-primary btn-lg">{user ? "Continue learning" : "Start my first quest"}</Link>
            <a href="#how" className="btn btn-ghost btn-lg">How it works</a>
          </div>
          <p className="mt-3 text-sm text-muted">Free to try · works on your phone · comes with a demo book</p>
        </div>
        <div className="card p-5">
          <div className="flex flex-wrap items-end justify-around gap-y-2 overflow-hidden rounded-2xl bg-card2 px-2 pb-2 pt-5">
            {[[0, 1], [1, 0.95], [2, 0.76], [3, 0.97], [2, 0.6], [3, 0.92]].map(([s, h], i) => (
              <Plant key={i} stage={s} health={h} hue={HUES[i % HUES.length]} size={50} />
            ))}
          </div>
          <p className="mt-3 text-center text-sm font-semibold">Your Memory Garden</p>
          <p className="text-center text-sm text-muted">Each idea you learn is a plant. It droops as the memory fades — a 2-minute review waters it.</p>
        </div>
      </section>
      <section id="how" className="mx-auto max-w-5xl px-4 py-10">
        <h2 className="display text-center text-3xl font-semibold">Three steps, on repeat</h2>
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {steps.map((s, i) => (
            <div key={i} className="card p-6">
              <div className="text-4xl" aria-hidden>{s.emoji}</div>
              <h3 className="mt-3 text-lg font-extrabold">{s.title}</h3>
              <p className="mt-1 text-muted">{s.body}</p>
            </div>
          ))}
        </div>
      </section>
      <section className="mx-auto max-w-5xl px-4 py-10">
        <div className="card grid items-center gap-6 p-6 md:grid-cols-2">
          <div>
            <h2 className="display text-2xl font-semibold">Why coming back matters</h2>
            <p className="mt-2 text-muted">We forget most of what we study within days. But each time you successfully recall something, the memory lasts longer — so reviews can be spaced further and further apart. QPrep schedules those moments for you, and keeps each one to a couple of multiple-choice questions.</p>
            <ul className="mt-4 space-y-2 text-sm">
              <li>✅ Quizzing beats re-reading (retrieval practice)</li>
              <li>✅ Spread out beats cramming (spacing effect)</li>
              <li>✅ Mixed review beats one topic at a time (interleaving)</li>
              <li>✅ An AI tutor that asks before it tells (Socratic and worked examples)</li>
            </ul>
          </div>
          <Curve />
        </div>
      </section>
      <footer className="mx-auto max-w-5xl px-4 py-10 text-center text-sm text-muted">
        <Link href={user ? "/app" : "/signup"} className="btn btn-primary btn-lg">{user ? "Back to my quests" : "Plant your first idea"}</Link>
        <p className="mt-6">QPrep · effort grows knowledge 🌱</p>
      </footer>
    </main>
  );
}
