// "Every step explained": a full solution for a student who understands ideas but
// forgets methods within a week. Claude solves the exercise, lists EVERY rule, formula,
// identity, definition and algebra trick it used (moving terms, sign rules, simplifying
// fractions, unit conversions…), and only then writes:
//   Teorija    – each item: what it is, WHEN to use it (how to spot it), a mini example
//   Sprendimas – numbered steps, each naming the Teorija item(s) it uses
//   Patikra    – checking the answer
// Coverage rule: every step references a Teorija item. cleanWork enforces the links and
// marks a step without one, so a gap shows instead of hiding.
// Claude returns it as JSON (see stepWorkPrompt); StepWork.tsx draws it.

export interface WorkRule { id: string; name: string; what: string; when: string; example: string }
// part: the exercise part's id ("a") or "" for shared steps / an exercise without parts.
// uses: ids of Teorija items; empty means the step broke the coverage rule.
export interface WorkStep { part: string; text: string; uses: string[] }
export interface StepWork { theory: WorkRule[]; steps: WorkStep[]; check: string[]; answer: string }

const str = { type: "string" } as const;
const strs = { type: "array", items: str } as const;
const obj = (props: Record<string, unknown>) => ({
  type: "object",
  properties: props,
  required: Object.keys(props),
  additionalProperties: false,
}) as const;

// Small on purpose: structured output rejects big schemas.
export const STEP_WORK_SCHEMA = {
  type: "object",
  properties: {
    error: { type: ["string", "null"] },
    theory: { type: "array", items: obj({ id: str, name: str, what: str, when: str, example: str }) },
    steps: { type: "array", items: obj({ part: str, text: str, uses: strs }) },
    check: strs,
    answer: str,
  },
  required: ["error", "theory", "steps", "check", "answer"],
  additionalProperties: false,
} as const;

type Rec = Record<string, unknown>;
const s = (x: unknown) => (typeof x === "string" ? x.trim() : "");
const list = (x: unknown) => (Array.isArray(x) ? x.map(s).filter(Boolean) : []);
const recs = (x: unknown) => (Array.isArray(x) ? x : []).map((r) => (r && typeof r === "object" ? r : {}) as Rec);

// Whatever came back (or was saved), as usable work: Teorija numbered 1, 2, 3… in order,
// and every step's references pointing at items that exist. Null when there is nothing.
export function cleanWork(x: unknown): StepWork | null {
  const o = (x && typeof x === "object" ? x : {}) as Rec;
  const raw = recs(o.theory).map((t) => ({ id: s(t.id), name: s(t.name), what: s(t.what), when: s(t.when), example: s(t.example) })).filter((t) => t.name || t.what);
  // Claude's ids, renumbered so "naudojam 2 taisyklę" always matches the list's numbers.
  const ren = new Map<string, string>();
  const theory = raw.map((t, i) => {
    const id = String(i + 1);
    if (t.id && !ren.has(t.id)) ren.set(t.id, id);
    ren.set(id, ren.get(id) || id);
    return { ...t, id };
  });
  const ref = (u: string) => ren.get(u) || ren.get(u.replace(/\D/g, "")) || "";
  const steps = recs(o.steps)
    .map((t) => ({ part: s(t.part), text: s(t.text), uses: [...new Set(list(t.uses).map(ref).filter(Boolean))] }))
    .filter((t) => t.text);
  if (!theory.length && !steps.length) return null;
  return { theory, steps, check: list(o.check), answer: s(o.answer) };
}

// Steps that break the coverage rule (no Teorija item named).
export const unlinked = (w: StepWork) => w.steps.filter((t) => !t.uses.length).length;

const refLine = (uses: string[]) => (uses.length ? ` *(naudojam ${uses.join(", ")} ${uses.length > 1 ? "taisykles" : "taisyklę"})*` : "");

// The work as Markdown, for Copy, the Notebook and the tutor chat.
export function workToMd(w: StepWork, label: (part: string) => string = (p) => p + ")"): string {
  let last = "";
  const steps = w.steps.map((t, i) => {
    const head = t.part && t.part !== last ? `\n**${label(t.part)}**\n\n` : "";
    last = t.part || last;
    return `${head}${i + 1}. ${t.text}${refLine(t.uses)}`;
  });
  return [
    "**Teorija**",
    w.theory.map((t) => `${t.id}. **${t.name}** – ${t.what}\n   - *Kada naudoti:* ${t.when}\n   - *Pvz.:* ${t.example}`).join("\n"),
    "",
    "**Sprendimas**",
    steps.join("\n"),
    w.answer ? `\n**Atsakymas:** ${w.answer}` : "",
    "",
    "**Patikra**",
    w.check.map((c) => `- ${c}`).join("\n"),
  ].join("\n");
}
