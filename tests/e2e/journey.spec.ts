import { test, expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import path from "node:path";

/**
 * Full journey with the offline (mock) model: sign up → demo quest → skill check → plan → study → report → quiz →
 * reward → garden → time travel → spaced review → tutor → notebook → settings.
 */
const db = new PrismaClient();
const shots = path.join(process.cwd(), "test-results", "shots");
let n = 0;
const shot = (page: Page, name: string, project: string) => page.screenshot({ path: path.join(shots, project, `${String(++n).padStart(2, "0")}-${name}.png`), fullPage: true });

/** Answer the question on screen. `right` chooses the correct option (looked up in the database). */
async function answer(page: Page, right: boolean, confidence: "Sure" | "Think so" | "Guessing" = "Sure") {
  const card = page.locator("[data-qid]");
  await expect(card).toBeVisible();
  const qid = await card.getAttribute("data-qid");
  const q = await db.question.findUniqueOrThrow({ where: { id: qid! } });
  const opts = JSON.parse(q.optionsJson) as { id: string }[];
  const idx = opts.findIndex((o) => (o.id === q.correctOptionId) === right);
  await card.getByRole("radio").nth(idx).click();
  await card.getByRole("button", { name: new RegExp(confidence) }).click();
  return qid!;
}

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
  await expect(page.getByRole("heading", { name: /Hi Riley/ })).toBeVisible();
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
      await page.getByRole("button", { name: /I'm done studying/ }).click();
      await expect(page.getByRole("heading", { name: "How did it go?" })).toBeVisible();
      await page.getByLabel(/Minutes studied/).fill("12");
      await page.getByRole("button", { name: "Difficulty 4 of 5" }).click();
      await page.getByLabel(/Notes/).fill("The overlap gets subtracted so it is not counted twice.");
      if (firstLearn) await shot(page, "report", P);
      firstLearn = false;
      await page.getByRole("button", { name: /Save and take the quick quiz/ }).click();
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
  await expect(page.getByText("The overlap gets subtracted so it is not counted twice.").first()).toBeVisible();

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
  for (let k = 0; k < 30; k++) {
    const card = page.locator("[data-qid]");
    await expect(card.or(page.getByText("XP earned"))).toBeVisible();
    if (!(await card.isVisible().catch(() => false))) break;
    await answer(page, true, "Sure");
    await expect(page.getByText("Correct!")).toBeVisible();
    await page.getByRole("button", { name: "Continue" }).click();
  }
  await expect(page.getByRole("heading", { name: "Garden watered" })).toBeVisible();
  await expect(page.getByText("When you'll see these again")).toBeVisible();
  await shot(page, "review-reward", P);
  const after = await db.concept.findMany({ where: { topicId: topic.id, stability: { not: null } } });
  const grew = after.filter((a) => { const b = before.find((x) => x.id === a.id); return b && a.stability! > b.stability! && a.due! > b.due!; });
  expect(grew.length).toBeGreaterThan(0); // successful recall → longer-lasting memory and a later next review

  // Dashboard, inbox
  await page.goto("/app");
  await expect(page.getByRole("heading", { name: "Daily quests" })).toBeVisible();
  await shot(page, "dashboard", P);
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
