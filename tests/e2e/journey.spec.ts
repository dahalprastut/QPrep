import { test, expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import path from "node:path";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";

/**
 * Full journey with the offline (mock) model: sign up → demo quest → skill check → plan → study → report → quiz →
 * reward → garden → time travel → spaced review → tutor → notebook → settings.
 */
const db = new PrismaClient();
const shots = path.join(process.cwd(), "test-results", "shots");
let n = 0;
const shot = (page: Page, name: string, project: string) => page.screenshot({ path: path.join(shots, project, `${String(++n).padStart(2, "0")}-${name}.png`), fullPage: true });

const EXPLANATION = "The overlap gets subtracted so it is not counted twice.";

/** "Explain it from memory": write the explanation, check it against the key points, tick the first one. */
async function explain(page: Page, cont: RegExp) {
  await expect(page.getByRole("heading", { name: /^Explain .+ from memory$/ })).toBeVisible();
  await page.getByLabel("Your explanation from memory").fill(EXPLANATION);
  await page.getByRole("button", { name: "Check my explanation" }).click();
  await expect(page.getByRole("heading", { name: /of \d key points/ })).toBeVisible();
  const first = page.locator("li button[aria-pressed]").first();
  await first.click();
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: cont }).click();
}

/** Answer the question on screen. `right` chooses the correct option (looked up in the database). */
async function answer(page: Page, right: boolean, confidence: "Sure" | "Think so" | "Guessing" = "Sure") {
  const card = page.locator("[data-qid]");
  await expect(card).toBeVisible();
  // Outside the skill check the choices stay hidden until you have tried to recall the answer.
  const show = card.getByRole("button", { name: "Show the choices" });
  if (await show.isVisible().catch(() => false)) {
    await expect(card.getByRole("radio")).toHaveCount(0);
    await show.click();
  }
  const qid = await card.getAttribute("data-qid");
  const q = await db.question.findUniqueOrThrow({ where: { id: qid! } });
  const opts = JSON.parse(q.optionsJson) as { id: string }[];
  const idx = opts.findIndex((o) => (o.id === q.correctOptionId) === right);
  await card.getByRole("radio").nth(idx).click();
  await card.getByRole("button", { name: new RegExp(confidence) }).click();
  return qid!;
}

const NOTES = `# Containers
A container packages an application together with its libraries so that it runs the same way on every machine. An image is the read-only template that a container is started from, and a registry is the service that stores images so that teams can share them. A container is not a virtual machine: it shares the kernel of the host and isolates only the process, which is why it starts in seconds.

A Dockerfile is the recipe that describes how an image is built, one instruction at a time. Each instruction creates a layer, and layers are cached so that an unchanged step is not repeated on the next build. A volume is storage that outlives the container, which is how a database keeps its data when the container is replaced.

## Running containers
A port mapping connects a port on the host to a port inside the container so that traffic can reach the application. An environment variable passes configuration into the container without changing the image. A network lets containers find each other by name, and a compose file describes several containers that should be started together as one application.

A health check is a command that reports whether the application inside the container is ready to serve requests. A restart policy tells the engine what to do when a container stops, and a resource limit caps the memory and processor share that a container may use so that one service cannot starve the others.`;

test.afterAll(async () => {
  await db.$disconnect();
});

test("a learner goes from sign-up to a growing garden", async ({ page }, info) => {
  const P = info.project.name;
  n = 0;
  const email = `e2e-${P}-${Date.now()}@example.com`;

  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: /Remember it for good/ })).toBeVisible();
  await shot(page, "landing", P);

  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Riley Tester");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Create my account" }).click();
  // First stop after signing up: connect your own AI key (no free credit), or skip.
  await expect(page.getByRole("heading", { name: "Connect your AI model" })).toBeVisible();
  for (const p of ["DeepSeek", "Qwen", "Claude", "ChatGPT", "Kimi"]) await expect(page.getByRole("button", { name: p, exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Claude", exact: true }).click();
  await expect(page.getByRole("group", { name: "Suggested models" }).getByRole("button", { name: "claude-opus-5-5" })).toBeVisible();
  await shot(page, "welcome-ai", P);
  await page.getByRole("link", { name: "Skip for now" }).click();
  await expect(page.getByRole("heading", { name: /Hi Riley/ })).toBeVisible();
  await expect(page.getByText("Free AI credit")).toHaveCount(0); // nobody gets credit on the server's key
  await shot(page, "dashboard-empty", P);

  // New quest with the demo book
  await page.getByRole("link", { name: "Create a quest" }).click();
  await shot(page, "wizard-1", P);
  await page.getByRole("button", { name: /Try the demo book/ }).click();
  await expect(page.getByRole("heading", { name: "Fit it into your life" })).toBeVisible();
  await page.getByRole("button", { name: "1 month" }).click();
  await page.getByRole("button", { name: "30 min" }).click();
  await shot(page, "wizard-3", P);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByRole("heading", { name: "How long should it last?" })).toBeVisible();
  await expect(page.getByText("How you will learn it")).toBeVisible();
  await page.getByRole("button", { name: /For good/ }).click();
  await shot(page, "wizard-4", P);
  await page.getByRole("button", { name: /Build my knowledge map/ }).click();

  await expect(page.getByRole("heading", { name: "Your knowledge map is ready" })).toBeVisible({ timeout: 60_000 });
  await shot(page, "building-ready", P);
  await page.getByRole("button", { name: "Start the skill check" }).click();

  // Skill check: knows chapter 1, not the rest. Never shows right/wrong.
  await expect(page.locator("[data-qid]")).toBeVisible();
  await shot(page, "diagnostic", P);
  let asked = 0;
  const user = await db.user.findUniqueOrThrow({ where: { email } });
  for (; asked < 31; asked++) {
    if (page.url().includes("/results")) break;
    const card = page.locator("[data-qid]");
    if (!(await card.isVisible().catch(() => false))) {
      await page.waitForURL(/results/, { timeout: 30_000 });
      break;
    }
    const qid = (await card.getAttribute("data-qid"))!;
    const q = await db.question.findUniqueOrThrow({ where: { id: qid }, include: { concept: true } });
    if (q.concept.ordinal < 3) await answer(page, true, "Sure");
    else if (q.concept.ordinal === 4) await answer(page, false, "Sure"); // a confident mistake → misconception
    else await page.getByRole("button", { name: /I don't know yet/ }).click();
    await expect(page.getByText("Correct!")).toHaveCount(0);
    await Promise.race([page.waitForURL(/results/, { timeout: 30_000 }).catch(() => {}), expect(page.locator(`[data-qid="${qid}"]`)).toHaveCount(0, { timeout: 30_000 }).catch(() => {})]);
  }
  await page.waitForURL(/results/);
  await expect(page.getByText(/Your starting point:/)).toBeVisible();
  expect(asked).toBeGreaterThanOrEqual(12);
  expect(asked).toBeLessThanOrEqual(30);
  await expect(page.getByRole("heading", { name: /Gaps to fill first/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "How long will mastery take?" })).toBeVisible();
  await shot(page, "results", P);
  // What-if: change daily minutes and see the estimate react
  await page.getByLabel(/Minutes per study day/).fill("60");
  await expect(page.getByText(/at 60 min\/day/)).toBeVisible();
  await page.getByRole("button", { name: /build my plan/ }).click();

  await expect(page.getByRole("heading", { name: "Today's quest" })).toBeVisible();
  await expect(page.getByText("Your plan is ready 🎉")).toBeVisible();
  await shot(page, "today", P);
  const topic = await db.topic.findFirstOrThrow({ where: { userId: user.id } });
  expect(topic.retainGoal).toBe("YEARS"); // chosen in the wizard: shapes the review gaps and the upkeep after mastery
  expect(topic.status).toBe("ACTIVE");
  const base = `/app/topics/${topic.id}`;

  // Do every task for today. Learn tasks: study → report → 3-correct quiz. Others: quiz.
  let firstLearn = true;
  let firstQuiz = true;
  for (let guard = 0; guard < 8; guard++) {
    await page.goto(base);
    await expect(page.getByRole("heading", { name: "Today's quest" })).toBeVisible();
    const start = page.getByRole("button", { name: /^(Learn|Water|Fight|Refresh|Continue)$/ }).first();
    if (!(await start.isVisible().catch(() => false))) break;
    await start.click();
    await page.waitForURL(/\/(study|quiz)\//);
    if (page.url().includes("/study/")) {
      await expect(page.getByText(/From your material/)).toBeVisible();
      if (firstLearn) {
        await shot(page, "study-read", P);
        await page.getByRole("tab", { name: /Study guide/ }).click();
        await expect(page.getByRole("heading", { name: "The core idea" })).toBeVisible();
        await shot(page, "study-guide", P);
        await page.getByRole("tab", { name: /AI tutor/ }).click();
        await expect(page.getByText(/What do you get|What's your thinking/).first()).toBeVisible({ timeout: 20_000 });
        await page.getByLabel("Your message to the tutor").fill("I am not sure, maybe you add them?");
        await page.getByRole("button", { name: "Send" }).click();
        await expect(page.getByText(/what makes you say that/i)).toBeVisible({ timeout: 20_000 });
        await page.getByRole("button", { name: /Hint 1 of 4/ }).click();
        await expect(page.getByText(/Hint 1 — strategy/)).toBeVisible({ timeout: 20_000 });
        await shot(page, "study-tutor", P);
        await page.getByRole("button", { name: /Wrap up/ }).click();
        await expect(page.getByText(/Session wrapped up/)).toBeVisible({ timeout: 20_000 });
      }
      // The session: understand → explain from memory (material closed) → check → quiz.
      await page.getByRole("button", { name: /I understand it/ }).click();
      await expect(page.getByRole("heading", { name: "How did it go?" })).toBeVisible();
      await page.getByLabel(/Minutes studied/).fill("12");
      await page.getByRole("button", { name: "Difficulty 4 of 5" }).click();
      if (firstLearn) await shot(page, "report", P);
      await page.getByRole("button", { name: "Close the material and recall" }).click();
      await expect(page.getByText(/From your material/)).toHaveCount(0); // closed book
      if (firstLearn) await shot(page, "recall-write", P);
      await page.getByLabel("Your explanation from memory").fill(EXPLANATION);
      await page.getByRole("button", { name: "Check my explanation" }).click();
      await expect(page.getByRole("heading", { name: /0 of \d key points/ })).toBeVisible(); // offline: you check it yourself
      await page.locator("li button[aria-pressed]").first().click();
      await expect(page.getByRole("heading", { name: /1 of \d key points/ })).toBeVisible();
      if (firstLearn) await shot(page, "recall-check", P);
      firstLearn = false;
      await page.getByRole("button", { name: "Lock it in with the quiz" }).click();
      await page.waitForURL(/\/quiz\//);
    }
    // Quiz: first answer wrong once (to see feedback + relearning), then right.
    for (let k = 0; k < 40; k++) {
      if (await page.getByRole("link", { name: "Continue" }).isVisible().catch(() => false)) break;
      const card = page.locator("[data-qid]");
      await expect(card.or(page.getByRole("link", { name: "Continue" }))).toBeVisible();
      if (!(await card.isVisible().catch(() => false))) break;
      const wrongOnce = firstQuiz && k === 0;
      await answer(page, !wrongOnce, wrongOnce ? "Think so" : "Sure");
      await expect(page.getByText(wrongOnce ? "Not yet" : "Correct!")).toBeVisible();
      if (wrongOnce) await shot(page, "quiz-feedback", P);
      await page.getByRole("button", { name: "Continue" }).click();
    }
    await expect(page.getByText("XP earned")).toBeVisible({ timeout: 30_000 });
    if (firstQuiz) await expect(page.getByText(/Your first recall is tomorrow/)).toBeVisible();
    if (firstQuiz) await shot(page, "reward", P);
    firstQuiz = false;
    await page.getByRole("link", { name: "Continue" }).click();
    await page.waitForURL(new RegExp(`${topic.id}$`));
  }
  await page.goto(base);
  await expect(page.getByText("Done for today 🎉")).toBeVisible();
  await shot(page, "today-done", P);

  // Tabs
  for (const [tab, text] of [["path", "Milestone 1"], ["garden", "Memory Garden"], ["map", "How the ideas build on each other"], ["stats", "Progress to 100%"], ["notebook", "Mistakes log"], ["plan", "Your schedule"]] as const) {
    await page.goto(`${base}?tab=${tab}`);
    await expect(page.getByText(text).first()).toBeVisible();
    await shot(page, `tab-${tab}`, P);
  }
  await expect(page.getByText("The overlap gets subtracted")).toHaveCount(0); // we are on the plan tab now
  await page.goto(`${base}?tab=notebook`);
  await expect(page.getByText(EXPLANATION).first()).toBeVisible(); // the explanation was saved "in my own words"

  // Concept panel from the garden
  await page.goto(`${base}?tab=garden`);
  await page.getByRole("link", { name: /Sample Spaces and Events/ }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByText("Memory right now")).toBeVisible();
  await shot(page, "concept-panel", P);

  // Change the schedule → plan rebuilds
  await page.goto(`${base}?tab=plan`);
  const restIdx = (new Date().getDay() + 2) % 7; // a rest day that is not the day we time-travel to (+4)
  const restDay = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][restIdx];
  await page.getByLabel(`Minutes on ${restDay}`).fill("0");
  await page.getByRole("button", { name: /Save and rebuild my plan/ }).click();
  await expect(page.getByText(/plan updated/)).toBeVisible();
  expect(JSON.parse((await db.topic.findUniqueOrThrow({ where: { id: topic.id } })).availabilityJson)[restIdx]).toBe(0);

  // Time machine: jump ahead until a spaced review is due, then do it.
  await page.goto("/app/settings");
  await shot(page, "settings", P);

  // Bring your own key: pick a provider, save a key, see it in use, remove it. (The provider URL is redirected to a
  // closed local port by playwright.config.ts, so nothing leaves this machine.)
  await expect(page.getByText(/offline mode/)).toBeVisible();
  const kimi = page.getByRole("button", { name: "Kimi", exact: true });
  await kimi.click();
  await expect(kimi).toHaveAttribute("aria-pressed", "true");
  await page.getByLabel("Kimi API key").fill("sk-e2e-test-key-9876");
  await page.getByRole("button", { name: "Save key" }).click();
  await expect(page.getByText(/Using your Kimi key ending in 9876/)).toBeVisible();
  expect((await db.user.findUniqueOrThrow({ where: { email } })).llmKeyEnc).not.toContain("sk-e2e");
  await shot(page, "settings-own-key", P);
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Remove my key" }).click();
  await expect(page.getByText(/offline mode/)).toBeVisible();
  expect((await db.user.findUniqueOrThrow({ where: { email } })).llmKeyEnc).toBeNull();
  const before = await db.concept.findMany({ where: { topicId: topic.id, stability: { not: null } } });
  expect(before.length).toBeGreaterThan(0);
  await page.getByRole("button", { name: "+3 days" }).click();
  await expect(page.getByText(/Jumped \+3 days/)).toBeVisible();
  await page.getByRole("button", { name: "+1 day", exact: true }).click();
  await expect(page.getByText(/Jumped \+1 day/)).toBeVisible();
  await page.goto(base);
  await expect(page.getByText(/Time machine: you are 4 days in the future/)).toBeVisible();
  const water = page.getByRole("button", { name: "Water", exact: true }).first();
  await expect(water).toBeVisible();
  await shot(page, "today-after-4-days", P);
  await water.click();
  await page.waitForURL(/\/quiz\//);
  let deepReviews = 0;
  for (let k = 0; k < 30; k++) {
    const card = page.locator("[data-qid]");
    const recall = page.getByRole("heading", { name: /^Explain .+ from memory$/ });
    await expect(card.or(page.getByText("XP earned")).or(recall)).toBeVisible();
    if (await recall.isVisible().catch(() => false)) {
      // The best-established concept of the round is reviewed by explaining it from memory.
      await explain(page, /Save this recall/);
      await expect(page.getByText(/Not yet|recall/i).first()).toBeVisible();
      if (!deepReviews++) await shot(page, "review-recall", P);
      await page.getByRole("button", { name: "Continue" }).click();
      continue;
    }
    if (!(await card.isVisible().catch(() => false))) break;
    await answer(page, true, "Sure");
    await expect(page.getByText("Correct!")).toBeVisible();
    await page.getByRole("button", { name: "Continue" }).click();
  }
  expect(deepReviews).toBe(1);
  await expect(page.getByRole("heading", { name: "Garden watered" })).toBeVisible();
  await expect(page.getByText("When you'll see these again")).toBeVisible();
  await shot(page, "review-reward", P);
  const after = await db.concept.findMany({ where: { topicId: topic.id, stability: { not: null } } });
  const grew = after.filter((a) => { const b = before.find((x) => x.id === a.id); return b && a.stability! > b.stability! && a.due! > b.due!; });
  expect(grew.length).toBeGreaterThan(0); // successful recall → longer-lasting memory and a later next review

  // Dashboard, inbox
  await page.goto("/app");
  await expect(page.getByRole("heading", { name: "Daily quests" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /^\S* ?Probability\s*1 quest/ })).toBeVisible(); // the demo quest sits in a subject
  await shot(page, "dashboard", P);

  // A second quest goes into a subject, and a name holding two topics is split into two quests.
  await page.getByRole("link", { name: "Add quest" }).click();
  await expect(page.getByRole("button", { name: /Probability/ })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "New subject" }).click();
  await page.getByLabel("New subject name").fill("DevOps");
  await page.getByLabel(/Name this quest/).fill("Docker and AWS");
  await expect(page.getByText("This looks like 2 topics: Docker · AWS")).toBeVisible();
  await page.getByRole("button", { name: "Make separate quests" }).click();
  await expect(page.getByLabel(/Name this quest/)).toHaveValue("Docker");
  await expect(page.getByText("Saved for later:")).toBeVisible();
  await shot(page, "wizard-subject", P);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  // Upload a file: the browser sends it straight to storage, then creates the quest with its key.
  await page.getByRole("button", { name: /Upload a book or notes/ }).click();
  await expect(page.getByText(/up to 50 MB/).first()).toBeVisible();
  // A file over the limit (51 MB, which is still under 50 × 1024 × 1024 bytes) is refused at once, with the reason.
  await page.locator('input[type="file"]').setInputFiles({ name: "big-book.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(51_000_000) });
  await expect(page.getByText("This file is 51.0 MB, and the limit is 50 MB")).toBeVisible();
  await expect(page.getByRole("button", { name: "Next", exact: true })).toBeDisabled();
  await page.locator('input[type="file"]').setInputFiles({ name: "docker-notes.md", mimeType: "text/markdown", buffer: Buffer.from(NOTES) });
  await expect(page.getByText("docker-notes.md")).toBeVisible();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: /Build my knowledge map/ }).click();
  await expect(page.getByRole("heading", { name: "Your knowledge map is ready" })).toBeVisible({ timeout: 60_000 });
  const docker = await db.topic.findFirstOrThrow({ where: { title: "Docker", user: { email } } });
  expect(docker.sourceName).toBe("docker-notes.md");
  expect(docker.sourceKey).toMatch(/^incoming\//);
  await page.goto("/app");
  await expect(page.getByRole("heading", { name: /DevOps\s*2 quests/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "AWS" })).toBeVisible(); // planned for later, in the same subject
  await expect(page.getByText("Planned", { exact: true })).toBeVisible();
  await shot(page, "dashboard-subjects", P);

  // Import a whole wiki folder (a knowledge base an agent compiled), subfolders included: only its pages are used.
  const vault = path.join(process.cwd(), "test-results", `wiki-${P}`, "Docker knowledge base");
  rmSync(path.dirname(vault), { recursive: true, force: true });
  const [intro, running] = NOTES.replace(/^# Containers\n/, "").split("## Running containers\n");
  const wikiPage = (dir: string, id: string, title: string, type: string, body: string) => {
    mkdirSync(path.join(vault, dir), { recursive: true });
    writeFileSync(path.join(vault, dir, `${id}.md`), `---\nid: ${id}\ntitle: ${title}\ntype: ${type}\n---\n# ${title}\n\n${body}\n`);
  };
  wikiPage("wiki", "index", "Index", "index", "- [[docker]]");
  wikiPage("wiki/topics", "docker", "Docker", "topic", "- [[containers]]\n- [[running-containers]]");
  wikiPage("wiki/concepts", "containers", "Containers", "concept", `## Summary\n\n${intro} [SRC-001](../../raw/notes.md)`);
  wikiPage("wiki/guides", "running-containers", "Running containers", "guide", `## Steps\n\n${running}\n\n## Related knowledge\n\n- [[containers]]`);
  wikiPage("raw", "notes", "Raw notes", "note", "Raw notes are evidence, not pages to learn.");
  await page.goto("/app/topics/new");
  await page.getByRole("button", { name: /DevOps/ }).click();
  await page.getByLabel(/Name this quest/).fill("Docker wiki");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: /Import a wiki folder/ }).click();
  await page.locator("input#wiki").setInputFiles(vault);
  await expect(page.getByText("4 pages")).toBeVisible(); // index, topic, concept, guide; raw/ is left out
  await shot(page, "wizard-wiki", P);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: /Build my knowledge map/ }).click();
  await expect(page.getByRole("heading", { name: "Your knowledge map is ready" })).toBeVisible({ timeout: 60_000 });
  const fromWiki = await db.topic.findFirstOrThrow({ where: { title: "Docker wiki", user: { email } } });
  expect(fromWiki.sourceName).toBe("Docker knowledge base.wiki.json");
  const passages = await db.chunk.findMany({ where: { topicId: fromWiki.id } });
  expect(passages.map((c) => c.text).join(" ")).toContain("A container packages an application");
  expect(passages.map((c) => c.text).join(" ")).not.toMatch(/SRC-001|Raw notes are evidence|\[\[/);
  rmSync(path.dirname(vault), { recursive: true, force: true });
  await page.goto("/app/inbox");
  await shot(page, "inbox", P);

  // Another user cannot see this topic.
  const ctx2 = await page.context().browser()!.newContext();
  const p2 = await ctx2.newPage();
  await p2.goto(`http://localhost:${new URL(page.url()).port}${base}`);
  await expect(p2).toHaveURL(/login/);
  await ctx2.close();
  await db.user.delete({ where: { email } });
});
