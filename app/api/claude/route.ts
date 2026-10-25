import type Anthropic from "@anthropic-ai/sdk";
import { claude, errorCode, hasClaudeKey, MODEL } from "@/lib/claude";
import { photoContent } from "@/lib/photoContent";

// Vercel's free plan stops a request after 300 s (its maximum); long Claude answers need all of it.
export const maxDuration = 300;

// With "web": true Claude may search the web (Custom reading with no material).
// "effort" trades thinking for speed: Solve's faster settings send "low" or "medium".
const EFFORTS = ["low", "medium", "high"] as const;
type Effort = (typeof EFFORTS)[number];
const WEB_SEARCH: Anthropic.Beta.BetaToolUnion[] = [{ type: "web_search_20260209", name: "web_search", max_uses: 3 }];

// Streams Claude's answer as NDJSON lines:
//   {"t":"delta","text":"..."}            a piece of text
//   {"t":"done","truncated":bool}          finished
//   {"t":"error","code":"..."}             failed (partial text may already be shown)
export async function POST(req: Request) {
  if (!hasClaudeKey()) return Response.json({ code: "no_key" }, { status: 503 });
  const { prompt, images, pagePhotos, web, effort } = (await req.json().catch(() => ({}))) as { prompt?: string; images?: unknown; pagePhotos?: unknown; web?: boolean; effort?: string };
  const level: Effort = EFFORTS.includes(effort as Effort) ? (effort as Effort) : "high";
  if (!prompt || typeof prompt !== "string") return Response.json({ code: "bad_request" }, { status: 400 });
  const content = await photoContent(prompt, images, pagePhotos);

  const enc = new TextEncoder();
  const body = new ReadableStream({
    async start(ctl) {
      const send = (o: object) => ctl.enqueue(enc.encode(JSON.stringify(o) + "\n"));
      try {
        const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content }];
        // A web search turn can pause; it is resumed by sending the answer so far back.
        for (let round = 0; ; round++) {
          const stream = claude().beta.messages.stream(
            {
              model: MODEL,
              max_tokens: 64000,
              betas: ["server-side-fallback-2026-07-01"],
              fallbacks: "default",
              output_config: { effort: level },
              ...(web ? { tools: WEB_SEARCH } : {}),
              messages,
            },
            { signal: req.signal },
          );
          for await (const ev of stream) {
            if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") send({ t: "delta", text: ev.delta.text });
          }
          const msg = await stream.finalMessage();
          if (msg.stop_reason === "pause_turn" && round < 3) {
            messages.push({ role: "assistant", content: msg.content });
            continue;
          }
          if (msg.stop_reason === "refusal") send({ t: "error", code: "refused" });
          else send({ t: "done", truncated: msg.stop_reason === "max_tokens" || msg.stop_reason === "pause_turn" });
          break;
        }
      } catch (e) {
        if (!req.signal.aborted) {
          console.error("[claude] stream failed:", e);
          send({ t: "error", code: errorCode(e) });
        }
      } finally {
        try { ctl.close(); } catch {}
      }
    },
  });
  return new Response(body, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } });
}
