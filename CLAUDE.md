# QPrep

Product spec and research: `docs/BUILD_PLAN.md`. Where the build differs from it: `docs/DECISIONS.md`. The learning method and its evidence: `docs/research/how-to-learn-and-remember.html` (mapped to the code in `docs/DECISIONS.md`). Setup: `README.md`.

Stack: Next.js 16 (App Router, Cache Components off), TypeScript, Tailwind v4, Prisma + PostgreSQL, ts-fsrs. Production: Vercel + Supabase (Postgres and Storage), see `docs/DEPLOY.md`. Locally an embedded Postgres starts on demand (`src/server/local-postgres.ts`).
This Next.js version differs from older ones: check `node_modules/next/dist/docs/` before using an unfamiliar API.

Conventions:
- Learning logic (mastery, spacing, planning, notification policy, gamification) lives in `src/server/engine/` as pure, tested functions with no I/O. Tunables are in `engine/config.ts`.
- Services in `src/server/services/` load data, call the engine and save. Use `nowFor(user)` / `todayFor(user)` from `src/server/clock.ts`, never `new Date()`, so the time machine keeps working.
- All LLM calls go through `src/server/llm/gateway.ts` (Zod-validated JSON, budget cap). Every prompt in `llm/prompts.ts` has a `mock`, so `LLM_PROVIDER=mock` keeps the whole app working.
- **Never call a real LLM API while building or testing.** Use `LLM_PROVIDER=mock`, even if `LLM_API_KEY` is set. The owner has a small prepaid DeepSeek budget and runs `npm run smoke:llm` themselves. Never write an API key into any committed file.
- Every page and action must check ownership with `requireTopic()` / `requireUser()`.
- Files go through `src/server/storage.ts`, never the local filesystem: on Vercel there is no lasting disk.
- Work that can outlast a request (building a quest) must be resumable in steps; see `src/server/ingestion/pipeline.ts`. Start it with `kickIngestion()` from `src/server/background.ts`.
- Record design decisions in `docs/DECISIONS.md`.

Checks: `npm run typecheck && npm run lint && npm test && npm run simulate && npm run test:e2e`
