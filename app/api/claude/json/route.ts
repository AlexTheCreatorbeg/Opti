import { claude, errorCode, hasClaudeKey, MODEL } from "@/lib/claude";
import { photoContent, type UserContent } from "@/lib/photoContent";
import { SOLVE_MAP_SCHEMA } from "@/lib/solveMap";
import { STEP_WORK_SCHEMA } from "@/lib/stepWork";
import { MATH_DIAGRAM_SCHEMA } from "@/lib/mathDiagram";
import { CHECK_Q_SCHEMA } from "@/lib/checkQuestions";

// Vercel's free plan stops a request after 300 s (its maximum); long Claude answers need all of it.
export const maxDuration = 300;

// One JSON answer for Solve: the Solve Map, its teaching, its picture, or the check questions after it.
export async function POST(req: Request) {
  if (!hasClaudeKey()) return Response.json({ code: "no_key" }, { status: 503 });
  const b = (await req.json().catch(() => ({}))) as { kind?: string; prompt?: string; images?: unknown; pagePhotos?: unknown; effort?: string };
  // The Solve parts follow the device's Solve speed; the check questions are quick.
  const solve = b.kind === "solvemap" || b.kind === "stepwork" || b.kind === "mathdiagram";
  const effort = solve && (b.effort === "low" || b.effort === "high") ? b.effort : b.kind === "checkq" ? "low" : "medium";

  let content: UserContent;
  let schema: typeof SOLVE_MAP_SCHEMA | typeof STEP_WORK_SCHEMA | typeof MATH_DIAGRAM_SCHEMA | typeof CHECK_Q_SCHEMA;
  if (b.kind === "checkq" && typeof b.prompt === "string") {
    // The questions after a Solve: only the exercise and solution text, nothing uploaded.
    content = b.prompt.slice(0, 70000);
    schema = CHECK_Q_SCHEMA;
  } else if (solve && typeof b.prompt === "string") {
    content = await photoContent(b.prompt, b.images, b.pagePhotos);
    schema = b.kind === "solvemap" ? SOLVE_MAP_SCHEMA : b.kind === "stepwork" ? STEP_WORK_SCHEMA : MATH_DIAGRAM_SCHEMA;
  } else {
    return Response.json({ code: "bad_request" }, { status: 400 });
  }

  try {
    // Streamed only so the SDK allows a long answer; just the final message is used.
    const msg = await claude().beta.messages.stream(
      {
        model: MODEL,
        max_tokens: solve ? 64000 : 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort, format: { type: "json_schema", schema } },
        messages: [{ role: "user", content }],
      },
      { signal: req.signal },
    ).finalMessage();
    if (msg.stop_reason === "refusal") return Response.json({ code: "refused" }, { status: 422 });
    // Cut off before the JSON closed: the answer was too long for one request.
    if (msg.stop_reason === "max_tokens") return Response.json({ code: "too_long" }, { status: 502 });
    const text = msg.content.map((c) => (c.type === "text" ? c.text : "")).join("");
    if (!text.trim()) return Response.json({ code: "empty" }, { status: 502 });
    try {
      return Response.json({ data: JSON.parse(text) });
    } catch {
      return Response.json({ code: "invalid_json" }, { status: 502 });
    }
  } catch (e) {
    console.error("[claude/json] failed:", e);
    return Response.json({ code: errorCode(e) }, { status: 502 });
  }
}
