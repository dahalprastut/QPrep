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
npm run db:setup        # creates the tables in the local Postgres
npm run db:seed         # optional: demo account with 12 days of history (demo@qprep.local / demo12345)
npm run dev             # http://localhost:3000
```

The database is PostgreSQL. Locally you don't install anything: `npm run dev` starts an embedded Postgres (data in
`data/pg`, port 5433) and stops it again when you quit. Uploaded files go to `data/uploads`. Sign up, choose
**New quest → Try the demo book**, and you can use the whole app offline: it ships with a small probability book and
hand-written questions.

**Deploying:** free on Vercel + Supabase, step by step in [`docs/DEPLOY.md`](docs/DEPLOY.md).

**Database chores:** `npx prisma studio` shows the tables in your browser. `npm run db:clear-quests -- you@example.com`
removes one account's quests and progress but keeps the account. To wipe everything locally, stop the dev server,
delete `data/pg`, and run `npm run db:setup` again. After changing `prisma/schema.prisma`, run `npm run db:setup`.

## Try spaced repetition without waiting days

**Settings → Time machine** moves your account forward in time (+3 hours, +1 day, +1 week…). Reviews come due,
plants in the garden wilt, missed days re-flow the plan, and reminders fire, exactly as they would in real life.
"Back to now" returns to the present.

## AI: free credit and bring-your-own-key

Without any setup QPrep runs offline: simple auto-generated questions and a scripted tutor. A real model gives much
better questions, study guides and tutoring. There are two ways to get one, and they work together.

**1. A shared key with free credit per account (set by whoever runs the server).** Any OpenAI-compatible API works.
For DeepSeek, create `.env.local`:

```bash
LLM_PROVIDER=openai_compatible
LLM_BASE_URL=https://api.deepseek.com
LLM_API_KEY=sk-...            # never commit this
LLM_MODEL_SMART=deepseek-chat
LLM_MODEL_FAST=deepseek-chat
LLM_PRICE_IN=0.28             # USD per 1M tokens: copy from the provider's price page
LLM_PRICE_OUT=0.42
LLM_FREE_CREDIT_USD=1.00      # each account may spend this much of your key
LLM_BUDGET_USD=4.00           # hard stop for your key across all accounts
MAX_CONCEPTS=20               # keep a first test cheap
```

Every account then starts with $1.00 of AI credit. A bar under the header shows how much is left; it is worked out
from the tokens each of that learner's calls used. When it reaches zero the learner is told their free credit has run
out and is asked for their own key. `LLM_BUDGET_USD` is your total exposure: once it is spent, nobody gets free
calls, whatever their own balance says.

**2. A learner's own key.** In **Settings → AI model** a learner picks DeepSeek, Qwen, Claude, ChatGPT or Kimi and
pastes an API key. The key is checked, stored encrypted and used for that learner's requests only; their provider
bills them and free credit is no longer touched. This works even when the server has no shared key.

Cost guards: per-account credit, the overall cap, an output-token cap per call, and no real calls at all under test
or CI. Check that the shared key works (three tiny calls, well under a cent):

```bash
LLM_SMOKE_CONFIRM=yes npm run smoke:llm
```

The model is only used to read material once (concepts and question bank), to write study guides (cached), for the
tutor, and for short encouragement messages. Reviews, planning, scheduling, reminders and rewards never call it.

## Subjects and quests

A **subject** is the big area ("DevOps"); a **quest** is one chapter or theme inside it ("Docker"). Keep quests
small: each one has its own knowledge map, skill check and plan.

- Upload a whole book and QPrep splits it into chapter-sized quests in one subject. Only the first is built; the
  rest wait as "Not started" and cost nothing until you start them.
- Type a name that holds several topics ("Docker and AWS") and the wizard offers to make them separate quests.

## How it works

QPrep runs one learning method for everyone, taken from the research summary in
[`docs/research/how-to-learn-and-remember.html`](docs/research/how-to-learn-and-remember.html): test yourself instead
of rereading, and spread the sessions out. You tell it your deadline, your time and how long the knowledge has to last;
it does the rest.

| Step | What happens | Where |
|---|---|---|
| Ingest | Book → chapters → quest-sized parts → concepts with prerequisites and key points → question bank | `src/server/ingestion`, `src/server/llm` |
| Skill check | 16–30 adaptive questions; stops when more questions would not change the plan | `src/server/engine/diagnostic.ts` |
| Plan | Day-by-day schedule inside your time budget: reviews first, then new learning, boss battles | `src/server/engine/planner.ts` |
| 1. Understand | Read once, actively (or use the study guide or the AI tutor, which asks before it tells) | `src/components/study.tsx`, `src/server/services/tutor.ts` |
| 2. Recall | Material closed: explain the concept from memory, as if teaching a beginner | `src/components/recall-card.tsx` |
| 3. Check | Your explanation against the key points, with feedback on what was missed | `checkRecall` in `src/server/services/learn.ts` |
| 4. Quiz | Answer from memory before the choices appear; 3 correct plant the concept | `src/components/quiz-card.tsx` |
| 5. Remember | First review the next day, then at widening gaps set by your retention goal; mastered concepts stay in upkeep | `src/server/engine/srs.ts` |
| Re-plan | After every session, missed day or schedule change | `src/server/services/plan.ts` |
| Nudge | The day-after recall and the final recall before a deadline lead the reminders; quiet hours respected | `src/server/engine/notify.ts` |

All learning rules live in `src/server/engine/` as pure functions; their parameters are in `engine/config.ts`.

## Tests

```bash
npm test                      # engine unit tests
npm run simulate              # a simulated learner goes from sign-up to 100% (args: accuracy deadlineDays skipEvery)
npm run test:e2e              # full browser journey on phone and desktop sizes (starts the dev server)
```

If Chromium is missing system libraries and you cannot use sudo, see `scripts/e2e.sh`.
