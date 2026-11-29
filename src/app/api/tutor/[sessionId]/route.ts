import { getUser } from "@/server/auth";
import { db } from "@/server/db";
import { tutorTurn } from "@/server/services/tutor";
import { LlmUnavailable, LlmCreditsExhausted } from "@/server/llm/gateway";

export const maxDuration = 300;

export async function POST(req: Request, ctx: { params: Promise<{ sessionId: string }> }) {
  const user = await getUser();
  const { sessionId } = await ctx.params;
  const session = user ? await db.tutorSession.findFirst({ where: { id: sessionId, topic: { userId: user.id } }, include: { topic: true } }) : null;
  if (!user || !session) return new Response("Not found", { status: 404 });
  const body = (await req.json().catch(() => ({}))) as { content?: string; hint?: boolean };
  const cap = Number(process.env.TUTOR_DAILY_MESSAGE_CAP ?? 150);
  const since = new Date(Date.now() - 86400000);
  const recent = await db.tutorSession.findMany({ where: { topic: { userId: user.id }, createdAt: { gt: since } }, select: { messagesJson: true } });
  if (recent.reduce((s, r) => s + (r.messagesJson.match(/"role":"user"/g)?.length ?? 0), 0) >= cap) return new Response("You have reached today's tutor message limit. It resets tomorrow — a good moment to try the quiz instead.", { status: 429 });
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      try {
        for await (const piece of tutorTurn(session.topic, user, sessionId, body)) controller.enqueue(enc.encode(piece));
      } catch (e) {
        console.error("[tutor]", e);
        controller.enqueue(enc.encode(`\n\n_${e instanceof LlmCreditsExhausted ? e.message : e instanceof LlmUnavailable ? `The AI tutor is unavailable right now (${e.message})` : "Something went wrong. Please try again."}_`));
      }
      controller.close();
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" } });
}
