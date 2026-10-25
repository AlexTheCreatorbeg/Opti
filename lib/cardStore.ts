import "server-only";
import { cleanDeck, type CardFields, type CardState } from "./srs";

const STATES: CardState[] = ["new", "learning", "review", "relearning"];
const DAYKEY = /^\d{4}-\d{2}-\d{2}$/;
const n = (x: unknown, min: number, max: number) => (typeof x === "number" && Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : undefined);

// The fields of a card sent by the Flashcards tab, cleaned. Anything missing or wrong is left out.
export function cleanCard(b: Record<string, unknown>): CardFields {
  const out: CardFields = {};
  if (typeof b.front === "string") out.front = b.front.slice(0, 20000);
  if (typeof b.back === "string") out.back = b.back.slice(0, 20000);
  if (typeof b.answer === "string") out.answer = b.answer.trim().slice(0, 200);
  if (typeof b.deck === "string") out.deck = cleanDeck(b.deck).slice(0, 200);
  if (Array.isArray(b.tags)) out.tags = [...new Set(b.tags.filter((t): t is string => typeof t === "string").map((t) => t.replace(/\s+/g, "_").slice(0, 40)).filter(Boolean))].slice(0, 20);
  if (STATES.includes(b.state as CardState)) out.state = b.state as CardState;
  const nums: [keyof CardFields, number, number][] = [["cloze", 0, 99], ["due", 0, 1e14], ["ivl", 0, 36500], ["ease", 1.3, 10], ["step", 0, 20], ["reps", 0, 1e6], ["lapses", 0, 1e6]];
  for (const [k, lo, hi] of nums) {
    const v = n(b[k], lo, hi);
    if (v !== undefined) (out as Record<string, number>)[k] = v;
  }
  if (typeof b.suspended === "boolean") out.suspended = b.suspended;
  if (b.introduced === null || (typeof b.introduced === "string" && DAYKEY.test(b.introduced))) out.introduced = b.introduced as string | null;
  if (b.last === null) out.last = null;
  else { const v = n(b.last, 0, 1e14); if (v !== undefined) out.last = v; }
  return out;
}
