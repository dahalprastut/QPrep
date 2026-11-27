import { getUser } from "@/server/auth";
import { db, j } from "@/server/db";

/** Download the whole knowledge base of a topic as one Markdown file. */
export async function GET(_: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getUser();
  const { id } = await ctx.params;
  const topic = user ? await db.topic.findFirst({ where: { id, userId: user.id }, include: { milestones: { orderBy: { ordinal: "asc" } }, concepts: { orderBy: { ordinal: "asc" } }, notes: { orderBy: { createdAt: "asc" } } } }) : null;
  if (!topic) return new Response("Not found", { status: 404 });
  const misses = await db.attempt.findMany({ where: { topicId: id, correct: false, context: { not: "DIAGNOSTIC" } }, orderBy: { createdAt: "desc" }, take: 200 });
  const qs = await db.question.findMany({ where: { id: { in: [...new Set(misses.map((m) => m.questionId))] } } });
  let md = `# ${topic.title}\n\n${topic.goal}\n\n`;
  for (const m of topic.milestones) {
    md += `## ${m.title}\n\n${m.objective}\n\n`;
    for (const c of topic.concepts.filter((x) => x.milestoneId === m.id)) {
      md += `### ${c.name}\n\n*Status: ${c.status.toLowerCase()} · understanding ${Math.round(c.pKnown * 100)}%*\n\n${c.summary}\n\n`;
      if (c.studyGuide) md += `${c.studyGuide}\n\n`;
      for (const n of topic.notes.filter((x) => x.conceptId === c.id)) md += `**${n.title}** (${n.createdAt.toISOString().slice(0, 10)})\n\n${n.body}\n\n`;
    }
  }
  const loose = topic.notes.filter((n) => !n.conceptId);
  if (loose.length) md += `## Other notes\n\n${loose.map((n) => `**${n.title}**\n\n${n.body}`).join("\n\n")}\n\n`;
  if (qs.length) {
    md += `## Mistakes log\n\n`;
    for (const q of qs) {
      const opts = j<{ id: string; text: string }[]>(q.optionsJson, []);
      md += `- **${q.stem.replace(/\n+/g, " ")}**\n  - Answer: ${opts.find((o) => o.id === q.correctOptionId)?.text}\n  - ${q.explanation.replace(/\n+/g, " ")}\n`;
    }
  }
  return new Response(md, { headers: { "Content-Type": "text/markdown; charset=utf-8", "Content-Disposition": `attachment; filename="${topic.title.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-") || "notebook"}.md"` } });
}
