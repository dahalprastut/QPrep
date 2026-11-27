# Decisions made while building

Where the build differs from `BUILD_PLAN.md`, and choices the plan left open.

## Infrastructure
- **SQLite instead of PostgreSQL + pgvector.** The build machine had no Docker or Postgres, and SQLite makes the app
  run with one command. Prisma is still the data layer, so moving to Postgres is a datasource change plus turning
  the JSON-in-text columns into JSON columns. Not suitable for several app servers writing at once.
- **No vector search.** The tutor retrieves a concept's own passages plus keyword-matched passages. A topic has at
  most a few hundred passages, so this is fast and good enough; embeddings can be added behind `retrieve()`.
- **One process, no job queue.** Ingestion runs in the background of the web process and resumes after a restart.
  A 60-second in-process ticker handles day rollovers and reminders. pg-boss was not needed.
- **Own email + password sign-in** (scrypt hashes, database sessions) instead of an auth library. No OAuth yet.
- **Next.js 16** with Cache Components switched off: every page is per-user and dynamic.
- **Hand-written service worker** (push + offline page) instead of Serwist. Offline answering of reviews with later
  sync is not built.

## Learning model
- **Learner state lives on the concept row.** A topic belongs to one user, so there is no separate state table.
- **Mastered** = at least 3 spaced successes, the last one a clean first-try recall, and memory stability of at
  least 21 days (shorter, down to 4 days, when the deadline window is short). The plan's P(known) ≥ 0.95 gate made
  weaker learners wait weeks for one more review, so it became "clean recall" plus P(known) ≥ 0.75.
- **Deadline handling.** The gap before the next review is capped at 35% of the days left, which keeps reviews
  spaced early on and naturally tightens them before the deadline. The separate "0.95 retention in the last two
  weeks" rule was dropped as redundant.
- **Progress %** is the average over concepts: 0 not started, 10–30% learning, 40–95% in review (grows with
  stability and successful reviews), 100% mastered. It shows 100% only when every in-scope concept is mastered.
- **Concepts known in the skill check** skip teaching and start with a review due within 2–5 days to confirm them.
- **Partly covered sessions** (less than "all of it") bank the progress without a quiz; the rest returns to the plan.
- **Skill check uses the question bank only** (multiple choice plus "I don't know" and confidence). Free-text
  questions and the "rephrase this question" button were left out to keep it fast and free of model calls.
- **Boss battles** do not change review dates, except that concepts answered badly get an early review. A failed
  battle can be retried the next day.

## AI
- **Mock mode is a real offline mode**, not only test fixtures: the demo book has hand-written content, other
  material gets heuristic concepts and fill-in-the-blank questions, and the tutor follows a script.
- **Open Mode** (no book) needs a real model. The model writes a short lesson per concept, which is then treated
  exactly like book text.
- **Question verification** (second model pass) is off by default to save money: `LLM_VERIFY_QUESTIONS=true`.
- **JSON mode + Zod validation with one repair retry** is used everywhere, because not every provider supports
  JSON-schema output.

## Not built yet
EPUB upload, OCR for scanned PDFs, an in-app PDF viewer (passages are shown as text with page numbers), email
reminders, streak repair, admin usage page, data export of everything (per-topic Markdown export exists).
