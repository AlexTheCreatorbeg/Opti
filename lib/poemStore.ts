import "server-only";
import { CODE_RE } from "./subjects";
import type { PoemFields, PoemProgress, StanzaHelp } from "./poems";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : undefined);
const ints = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((n): n is number => Number.isInteger(n) && n >= 0 && n < 200))].sort((a, b) => a - b) : []);

// The fields of a poem sent by the Revise tab, cleaned. Anything missing or wrong is left out.
export function cleanPoem(b: Record<string, unknown>): PoemFields {
  const out: PoemFields = {};
  const title = str(b.title, 200);
  if (title !== undefined) out.title = title;
  const author = str(b.author, 120);
  if (author !== undefined) out.author = author;
  if (typeof b.subject === "string" && CODE_RE.test(b.subject)) out.subject = b.subject;
  if (b.by === null || (typeof b.by === "string" && DATE.test(b.by))) out.by = b.by as string | null;
  if (Array.isArray(b.stanzas)) {
    const st = b.stanzas
      .filter(Array.isArray)
      .map((s: unknown[]) => s.filter((l): l is string => typeof l === "string").map((l) => l.trim().slice(0, 300)).filter(Boolean))
      .filter((s) => s.length)
      .slice(0, 100);
    if (st.length) out.stanzas = st;
  }
  const about = str(b.about, 1500);
  if (about !== undefined) out.about = about;
  if (Array.isArray(b.help))
    out.help = b.help.slice(0, 100).map((h: Partial<StanzaHelp> | null) => ({ gist: str(h?.gist, 600) || "", picture: str(h?.picture, 900) || "" }));
  if (b.prog && typeof b.prog === "object") {
    const p = b.prog as Partial<PoemProgress>;
    out.prog = {
      learned: ints(p.learned),
      reviews: Number.isInteger(p.reviews) && p.reviews! >= 0 ? Math.min(p.reviews!, 99) : 0,
      due: typeof p.due === "string" && DATE.test(p.due) ? p.due : null,
      weak: ints(p.weak),
      last: typeof p.last === "string" && DATE.test(p.last) ? p.last : null,
    };
  }
  return out;
}
