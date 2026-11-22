import type Anthropic from "@anthropic-ai/sdk";
import { claude, errorCode, hasClaudeKey, MODEL } from "@/lib/claude";
import { assistantSystem, tutorSystem } from "@/lib/prompts";

export const maxDuration = 300;

const MAX_TURNS = 40; // messages of the chat sent back each time
const MAX_MSG = 4000; // characters of one message
const MAX_CONTEXT = 60000; // characters of the exercise or the solution

const text = (x: unknown, max: number) => (typeof x === "string" ? x.slice(0, max) : "");

// The tutor chat beside every Solve. Claude gets only the exercise and the solution on
// the screen plus the chat itself, and no tools: it can only answer in words.
// kind "assistant" is the study assistant in the bottom toolbar: the same chat, with
// only the student's subject names and the page they are on, and no tools either.
// Streams NDJSON lines like /api/claude, so readStream reads both.
export async function POST(req: Request) {
  if (!hasClaudeKey()) return Response.json({ code: "no_key" }, { status: 503 });
  const b = (await req.json().catch(() => ({}))) as { kind?: unknown; subjects?: unknown; page?: unknown; subject?: unknown; lang?: unknown; exercise?: unknown; solution?: unknown; messages?: unknown };
  const chat = (Array.isArray(b.messages) ? b.messages : [])
    .slice(-MAX_TURNS)
    .map((m) => ({ role: (m as { role?: unknown })?.role === "assistant" ? "assistant" : "user", content: text((m as { text?: unknown })?.text, MAX_MSG).trim() }) as const)
    .filter((m) => m.content);
  while (chat.length && chat[0].role !== "user") chat.shift();
  if (!chat.length || chat[chat.length - 1].role !== "user") return Response.json({ code: "bad_request" }, { status: 400 });
  // Two messages in a row from one side (a failed answer left out) are joined.
  const messages: Anthropic.MessageParam[] = [];
  for (const m of chat) {
    const last = messages[messages.length - 1];
    if (last && last.role === m.role) last.content += "\n\n" + m.content;
    else messages.push({ role: m.role, content: m.content });
  }
  const system = b.kind === "assistant"
    ? assistantSystem(text(b.subjects, 600), text(b.page, 40))
    : tutorSystem(text(b.subject, 80) || "school", b.lang === "en" ? "en" : "lt", text(b.exercise, MAX_CONTEXT), text(b.solution, MAX_CONTEXT));

  const enc = new TextEncoder();
  const body = new ReadableStream({
    async start(ctl) {
      const send = (o: object) => ctl.enqueue(enc.encode(JSON.stringify(o) + "\n"));
      try {
        const stream = claude().beta.messages.stream(
          {
            model: MODEL,
            max_tokens: 8000,
            betas: ["server-side-fallback-2026-07-01"],
            fallbacks: "default",
            output_config: { effort: "low" },
            system,
            messages,
          },
          { signal: req.signal },
        );
        for await (const ev of stream) {
          if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") send({ t: "delta", text: ev.delta.text });
        }
        const msg = await stream.finalMessage();
        if (msg.stop_reason === "refusal") send({ t: "error", code: "refused" });
        else send({ t: "done", truncated: msg.stop_reason === "max_tokens" });
      } catch (e) {
        if (!req.signal.aborted) {
          console.error("[tutor] stream failed:", e);
          send({ t: "error", code: errorCode(e) });
        }
      } finally {
        try { ctl.close(); } catch {}
      }
    },
  });
  return new Response(body, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } });
}
