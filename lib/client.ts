// Browser helpers shared by the tabs: calling Opti's server and reading Claude's stream.

export class UiError extends Error {}

export const CLAUDE_COPY: Record<string, string> = {
  no_key: "ANTHROPIC_API_KEY is missing. Add it to .env.local and restart the dev server.",
  auth: "Claude rejected the API key. Check ANTHROPIC_API_KEY in .env.local.",
  rate_limited: "You've hit a usage limit. Wait a bit, then try again.",
  refused: "Claude declined this request. Try a different task or instruction.",
  empty: "Claude returned nothing. Try again.",
  invalid_json: "Opti couldn't read Claude's answer. Try again.",
  prompt_too_large: "This is too much at once. Pick one task and try again.",
  schema: "Opti asked Claude for an answer shape it can't build. This is Opti's bug, not your task: tell Claude in the OPTI project.",
  too_long: "Claude's answer got too long for one go. Try again, or solve fewer parts at once.",
  overloaded: "Claude is busy right now. Try again in a minute.",
};
export const claudeErr = (code?: string) => CLAUDE_COPY[code || ""] || "Something went wrong reaching Claude. Try again.";

export async function getJson(url: string, init?: RequestInit) {
  let r: Response;
  try {
    r = await fetch(url, { cache: "no-store", ...init });
  } catch {
    throw new UiError("Couldn't reach Opti's server. Is it running?");
  }
  if (r.status === 401) location.replace("/login"); // logged out, e.g. after the password changed
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new UiError(j.error || claudeErr(j.code));
  return j;
}

export const postJson = (url: string, body: unknown, method = "POST") =>
  getJson(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

// Reads one of Claude's streams from /api/claude (or /api/tutor), calling onText with the text so far.
// text is null when it failed (err says why) or was stopped (err is empty).
// A cut-short answer keeps its text and says so in err.
export async function readStream(body: object, signal: AbortSignal, onText: (text: string) => void, url = "/api/claude"): Promise<{ text: string | null; err: string }> {
  let text = "";
  try {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
    if (!r.ok || !r.body) {
      if (r.status === 401) location.replace("/login");
      const j = await r.json().catch(() => ({}));
      return { text: null, err: claudeErr(j.code) };
    }
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    let end: { t: string; code?: string; truncated?: boolean } | null = null;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        if (!line.trim()) continue;
        const ev = JSON.parse(line);
        if (ev.t === "delta") { text += ev.text; onText(text); }
        else end = ev;
      }
    }
    if (!end) return { text: null, err: "The connection dropped before the answer finished. Try again." };
    if (end.t === "error") return { text: null, err: claudeErr(end.code) };
    return { text, err: end.truncated ? "The answer was cut short. Pick one task and try again." : "" };
  } catch (e) {
    return { text: null, err: (e as Error).name === "AbortError" ? "" : "Lost the connection to Opti's server. Try again." };
  }
}

// Repaints at most every 900 ms so MathJax keeps up with a stream.
export function painter(paint: () => void) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let last = 0;
  const run = () => { timer = null; last = Date.now(); paint(); };
  return {
    schedule: () => { if (!timer) timer = setTimeout(run, Math.max(0, 900 - (Date.now() - last))); },
    stop: () => { if (timer) clearTimeout(timer); timer = null; },
  };
}
