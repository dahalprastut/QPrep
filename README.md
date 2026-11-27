# QPrep

Learn anything and remember it for good. QPrep checks what you already know, builds a daily plan around your
schedule, teaches from your own book (or with an AI tutor), quizzes you with short multiple-choice questions and
brings every concept back at the right moment so it sticks. Progress, streaks and a "Memory Garden" keep it fun.

The research and the full product spec are in [`docs/BUILD_PLAN.md`](docs/BUILD_PLAN.md).
Where the build differs from that plan, [`docs/DECISIONS.md`](docs/DECISIONS.md) says how and why.

## Run it

```bash
npm install
cp .env.example .env    # only if .env does not exist yet
npx prisma db push      # creates the SQLite database in ./data
npm run db:seed         # optional: demo account with 12 days of history (demo@qprep.local / demo12345)
npm run dev             # http://localhost:3000
```

No other services are needed. Sign up, choose **New quest → Try the demo book**, and you can use the whole app
offline: it ships with a small probability book and hand-written questions.

For production: `npm run build && npm start` (set `ENABLE_TIME_TRAVEL=false`). Serve it over HTTPS so the app can be
installed on a phone and send push notifications.

## Try spaced repetition without waiting days

**Settings → Time machine** moves your account forward in time (+3 hours, +1 day, +1 week…). Reviews come due,
plants in the garden wilt, missed days re-flow the plan, and reminders fire, exactly as they would in real life.
"Back to now" returns to the present.

## Connect a real AI model

Offline mode uses simple auto-generated questions and a scripted tutor for your own material. A real model gives
much better questions, study guides and tutoring. Any OpenAI-compatible API works. For DeepSeek, create `.env.local`:

```bash
LLM_PROVIDER=openai_compatible
LLM_BASE_URL=https://api.deepseek.com
LLM_API_KEY=sk-...            # never commit this
LLM_MODEL_SMART=deepseek-chat
LLM_MODEL_FAST=deepseek-chat
LLM_PRICE_IN=0.28             # USD per 1M tokens: copy from the provider's price page
LLM_PRICE_OUT=0.42
LLM_BUDGET_USD=1.00           # the app stops calling the model once this much is spent
MAX_CONCEPTS=20               # keep a first test cheap
```

Cost guards: a hard budget cap, an output-token cap per call, and no real calls at all under test or CI.
Check that the connection works (three tiny calls, well under a cent):

```bash
LLM_SMOKE_CONFIRM=yes npm run smoke:llm
```

**Settings → AI model** shows what has been spent. The model is only used to read a book once (concepts and
question bank), to write study guides (cached), for the tutor, and for short encouragement messages. Reviews,
planning, scheduling, reminders and rewards never call it.

## How it works

| Step | What happens | Where |
|---|---|---|
| Ingest | Book → chapters → concepts with prerequisites → question bank | `src/server/ingestion`, `src/server/llm` |
| Skill check | 16–30 adaptive questions; the engine picks concept and difficulty and stops when more questions would not change the plan | `src/server/engine/diagnostic.ts` |
| Plan | Day-by-day schedule inside your time budget: reviews, refreshers, new learning, boss battles | `src/server/engine/planner.ts` |
| Learn | Read the passage, a study guide, or the AI tutor (Socratic or worked examples with a hint ladder) | `src/components/study.tsx`, `src/server/services/tutor.ts` |
| Report + quiz | 20-second report, then 3 correct answers plant the concept | `src/server/services/learn.ts` |
| Remember | FSRS schedules each review; success widens the gap, a miss brings it back sooner | `src/server/engine/srs.ts` |
| Re-plan | After every session, missed day or schedule change | `src/server/services/plan.ts` |
| Nudge | Reminders at your study time, quiet hours, learns when you respond | `src/server/engine/notify.ts` |

All learning rules live in `src/server/engine/` as pure functions; their parameters are in `engine/config.ts`.

## Tests

```bash
npm test                      # engine unit tests
npm run simulate              # a simulated learner goes from sign-up to 100% (args: accuracy deadlineDays skipEvery)
npm run test:e2e              # full browser journey on phone and desktop sizes (starts the dev server)
```

If Chromium is missing system libraries and you cannot use sudo, see `scripts/e2e.sh`.
