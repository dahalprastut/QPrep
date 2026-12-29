# Decisions made while building

Where the build differs from `BUILD_PLAN.md`, and choices the plan left open.

## Infrastructure
- **PostgreSQL, on Supabase in production** (it started on SQLite, which needs a lasting disk that Vercel doesn't
  have). Locally, an embedded Postgres (`embedded-postgres`, matching Supabase's major version 17) starts with
  `npm run dev`, the scripts and the test runners, so nothing has to be installed. Unit and browser tests use their
  own databases (`qprep_test`, `qprep_e2e`), emptied at the start of each run. JSON is still kept in text columns.
- **Files in Supabase Storage** (`src/server/storage.ts`), or `data/uploads` locally. Vercel functions accept at
  most 4.5 MB per request, so the browser uploads books straight to storage with a signed URL and then creates the
  quest with the file's key. A key is only accepted inside the uploading learner's own `incoming/<userId>/` folder.
- **Upload limit: 50 MB, counted as 50,000,000 bytes** (`MAX_UPLOAD_MB`, `src/lib/uploads.ts`). Supabase's free
  plan refuses larger files, and Supabase counts 1 MB as 1,000,000 bytes. The wizard shows the limit and checks the
  size as soon as a file is chosen; if storage still refuses a file, the learner is told it is too large rather than
  to check their connection. Raising the limit needs a paid Supabase plan and a higher bucket limit as well.
- **No vector search.** The tutor retrieves a concept's own passages plus keyword-matched passages. A topic has at
  most a few hundred passages, so this is fast and good enough; embeddings can be added behind `retrieve()`.
- **Builds in steps, no job queue.** Vercel stops a request after 300 s, and a real model can take longer than that
  to build a quest. So a build runs as small steps (one model call, or three in parallel) with its state saved in
  the topic after each step; one request works for up to `INGEST_STEP_SECONDS` (120 s on Vercel, unlimited locally)
  and the next carries on. Steps are started after the response (`after()`) by the creating request, by the building
  screen's status polling, and by the scheduled tick. A lease column keeps two requests from working on one build.
  Every repeated step replaces what it wrote, so a step cut short can simply run again.
- **Scheduled work without a server.** Locally a 60-second in-process ticker handles day rollovers, reminders and
  unfinished builds. On Vercel there is no long-running process, so `/api/cron/tick` (protected by `CRON_SECRET`)
  does the same job; Supabase's pg_cron calls it every 5 minutes (Vercel's own cron is limited to once a day on
  the free plan and is kept only as a fallback). Day rollovers also still happen lazily on the first page load.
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

## The learning method (from `docs/research/how-to-learn-and-remember.html`)
One method for every learner. They are asked what they need (deadline, minutes, how long it must last), not which
technique to use: choosing between techniques is exactly where learners go wrong, because the weak ones feel best.

| Finding | What the app does |
|---|---|
| Retrieval practice beats re-exposure; recall beats recognition | A learn session is Understand → **explain it from memory** (material closed) → check → quiz. Quiz choices stay hidden until the learner has tried to answer. In each review round the best-established concept is reviewed by free recall instead of a question. |
| Feedback nearly doubles the testing effect | Every recall is checked against the concept's key points (by the model, or by the learner offline); every question shows why the answer is right. A blank recall still gets the feedback. |
| Keep testing what was already recalled | Nothing leaves the review rota. After 100% the plan keeps scheduling upkeep reviews until the retention goal is met. |
| First review within a day, after sleep | The first gap is always one day. That review earns a small bonus and leads the reminder. |
| Gap ≈ a share of the retention interval, shrinking as it grows | `gapShare()`: 25% of a week, ~30% of one to two months, 7% of a year. The horizon is days to the deadline plus the retention goal (0 / 90 / 365 days). |
| No schedule is magic; spacing and retrieving matter more than the progression | The 1-3-7-14-30-60 ladder is only an upper bound per review. FSRS can ask for less. |
| Tune by feel: effortful but successful | A clean recall moves up a rung, an effortful one repeats the rung, a failed one goes back to the next day. |
| Work backwards from the test | No gap jumps past two days before the deadline, so everything is recalled once more just before it. |
| Elaboration, teaching without notes | The recall step asks for an explanation "as if teaching a beginner", including why. Guide and tutor prompts ask "why" and for step-by-step self-explanation. |
| Interleaving, except for vocabulary | Review rounds mix milestones. The outline call flags vocabulary-like material, which stays in blocks. |
| Dual coding | Guide and recall step ask the learner to sketch it themselves. |
| Rereading and summarising build familiarity, not memory | The study screen says so and offers one active read, then closes the material. |

- **Mastered** now also needs a clean recall after a real gap (7 days, or 15% of a short deadline window). Before,
  two close reviews could reach 100%. Until a concept is mastered its gap never exceeds that proven gap, so a weak
  learner is not left waiting weeks for the next attempt.
- **Key points** per concept (3-5 statements) come from the extraction call, or from the offline heuristic (summary
  plus defining sentences). They are what a recall is checked against. Older quests get theirs on first use.
- **Self-check offline.** Without a model the learner ticks the points their explanation had. It is self-report,
  like the old confidence slider it replaces, but anchored to concrete statements.
- **The tutor-style choice left the wizard** (still in plan settings). The wizard asks for the retention goal instead.
- **Honest limits.** The research page itself notes that no fixed schedule has been validated as a package and that
  most evidence is for factual recall at short delays; the ladder and thresholds are our application of it, tunable
  in `engine/config.ts`. Covert recall before multiple choice is our reading of "answer before you flip the card".

## AI access per learner
- **Learners bring their own key.** A call uses the learner's own API key if they saved one, otherwise the offline
  generator. New accounts land on **Connect your AI model** (`/app/welcome`) right after signing up, and can skip it.
  Free credit on the server's key exists but is off: it only applies if `LLM_FREE_CREDIT_USD` is set (it used to
  default to $1 per account; the owner decided not to fund learners' AI use).
- **How "credit left" is known.** Providers do not report spend per end user, so QPrep keeps its own ledger: every
  call on the shared key writes an `LlmCall` row with the token counts the provider returned, priced with
  `LLM_PRICE_IN` / `LLM_PRICE_OUT`, and tagged with the learner. Credit left = limit minus the sum of their rows. It
  is as accurate as those two prices; a streamed reply without usage data is estimated from its length.
- **`LLM_BUDGET_USD` is now the cap for the shared key across all accounts**, on top of the per-learner limit. It is
  the owner's real exposure. When it is reached, learners are told free credit is unavailable and asked for a key.
- **When credit runs out** AI features stop with a message that says so and links to Settings. Reviews, plans and
  reminders never used the model and keep working. New quests are refused up front (the demo book still builds,
  offline) so that a build does not fail halfway. There is no silent fallback to offline questions for own material.
- **Own keys** (DeepSeek, Qwen, Claude, ChatGPT, Kimi) are checked with the provider's free model-list request,
  stored AES-256-GCM encrypted (`APP_SECRET`, or a generated `data/secret.key`), never sent back to the browser,
  and never counted against credit. Base URLs are fixed presets, not user input, so the server cannot be pointed at
  arbitrary hosts. Qwen and Kimi have separate international and mainland-China endpoints.
- **Claude uses the official Anthropic SDK** (Messages API), not an OpenAI-compatible shim: default
  `claude-opus-5-5`, adaptive thinking at low effort, no sampling parameters, and server-side refusal fallback on the
  models that support it. The other four share the OpenAI-style client, which retries once without a parameter a
  provider rejects (`max_tokens` → `max_completion_tokens`, `temperature`, `response_format`).

## Subjects and quest size
- **Subject → quests.** A subject is only a grouping (no plan of its own). A quest is meant to be one chapter or
  theme; each quest keeps its own knowledge map, skill check, plan and deadline.
- **Big material is split automatically** (`groupChapters`): consecutive chapters are packed into quests of at most
  `CFG.ingest.maxWordsPerQuest` (8,000) words; a chapter is never cut. The first quest is built; the others are
  created as `QUEUED` with their chapters saved, and are built (and paid for) only when the learner starts them.
- **Planned quests.** When a quest name holds several topics ("Docker and AWS") the wizard offers to split it; the
  extra topics become `QUEUED` placeholders without material, which open the wizard pre-filled.
- **One model call never sees the whole book.** Concept extraction reads a chapter in windows of
  `CFG.ingest.extractWindowChars`, passing only the names of earlier concepts. Before this, the part of a chapter
  beyond about 4,000 words was silently ignored.

## Imported wiki folders
A learner can import a whole wiki folder: a knowledge base an AI agent compiled from their raw notes (the "LLM
wiki" layout digitalHand writes: `wiki/{topics,concepts,entities,guides,comparisons,syntheses,sources}/*.md`,
`index.md`, YAML frontmatter, `[[wikilinks]]`). Any folder of Markdown pages works too. It is then treated like a book.
- **One file over the wire.** The browser reads the picked or dropped folder (subfolders included) and uploads its
  pages bundled as `<folder>.wiki.json` through the normal signed-URL upload, so the 50 MB limit and storage rules
  are unchanged and the server never needs a multi-file upload. Raw notes, templates, scripts, hidden folders
  (`.meta`, `.obsidian`) and agent files (`AGENTS.md`, `CLAUDE.md`) are left out (`keepWikiPath`, `src/lib/wiki.ts`).
- **What is taught.** Knowledge pages (concepts, entities, guides, comparisons, syntheses). Topic pages and the index
  only give the order; source summaries, glossary and log repeat what the pages say and are skipped. Sections that
  only point elsewhere (Related knowledge, Open questions, See also…), `[SRC-n]` citations and link syntax are removed.
- **Order.** Topics as `index.md` lists them; in a topic, pages in the order the topic page links them (fundamentals
  first). Pages no topic links to follow, grouped by subfolder.
- **Chapters** (`src/server/ingestion/wiki.ts`). One page is one chapter. A page longer than
  `CFG.ingest.wikiMaxChapterWords` (2,500) is split at its `##` sections into "part 1 of n" chapters, so a big concept
  is taught in several units and each still fits one extraction window. Consecutive short pages of one topic share a
  chapter up to `wikiChapterWords` (1,500), so a quest does not get a milestone per paragraph. After that the usual
  rules apply: chapters are packed into quests of at most 8,000 words, and the rest are queued in the same subject.
- Wikis over `wikiMaxWords` (400,000, about an 800-page book) are refused with a hint to import a subfolder. Zip
  files of a wiki are not accepted yet; the learner unzips and picks the folder.

## Visual design: the Q design system
- QPrep uses the shared Q design system (kept outside this repo, in `../designSystem/Q`). Its tokens are copied
  into `src/app/globals.css`, because Vercel builds only this repo. The app's own names (`--bg`, `--card`,
  `--primary`, `--accent`…) are mapped onto Q tokens, so Tailwind classes such as `bg-card` keep working.
- Day and Night themes follow the device setting.
- Purple as text uses `text-primary-text` (Q's `purple-text`). `q-purple` itself is too dark to read on Night.
- Teal accent → purple tint, orange streak → pink, gold → `warning`. Q has no teal or orange.
- Type is Plus Jakarta Sans only (500 body, 700 headings, 800 wordmark), plus Inconsolata for code. Fredoka is gone.
- The logo (`Logo` in `src/components/ui.tsx`) is the gradient Q mark followed by "Prep" as one word. The SVG is
  copied from the design system and must not be redrawn. `public/icon.svg` is Q's app icon, and the PNGs are
  rendered from it.
- Cards are Q panels: border, no shadow. Buttons are pills with no lift. The gradient belongs only to the Q mark
  and the `.q-streak` bar.

## Not built yet
EPUB upload, OCR for scanned PDFs, an in-app PDF viewer (passages are shown as text with page numbers), email
reminders, streak repair, admin usage page, data export of everything (per-topic Markdown export exists).
