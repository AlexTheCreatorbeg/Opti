// The teaching inside a Solve Map's "General solution", for a student who understands
// ideas but forgets methods within a week. Claude lists EVERY rule, formula, identity,
// definition and algebra trick the method uses (moving terms, sign rules, simplifying
// fractions…) and then solves a really simple example of the same kind, short: small
// calculations merged in (formula with the numbers → result), each step explained and
// naming the rule(s) it uses:
//   idea        – the main theory in plain words
//   theory      – Teorija: each rule, what it is, WHEN to use it (how to spot it), a mini example
//   example     – a really simple exercise of the same kind
//   steps       – its solution in a few BIG steps (2–3): each groups several small moves
//                 under one title, shows them as one chain of formulas, one short why,
//                 and the Teorija items it uses
//   check       – Patikra: checking the example's answer
// Coverage rule: every step references a Teorija item. cleanWork enforces the links and
// marks a step without one, so a gap shows instead of hiding.
// Written next to the map as its own small request (see stepWorkPrompt); SolveMap.tsx
// shows it in the General solution panel.

export interface WorkRule { id: string; name: string; what: string; when: string; example: string }
// uses: ids of Teorija items; empty means the step broke the coverage rule.
// title: what this big step does, in a few words (empty in work saved before it existed).
export interface WorkStep { title: string; text: string; why: string; uses: string[] }
export interface StepWork { idea: string; theory: WorkRule[]; example: string; steps: WorkStep[]; check: string[] }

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
    idea: str,
    theory: { type: "array", items: obj({ id: str, name: str, what: str, when: str, example: str }) },
    example: str,
    steps: { type: "array", items: obj({ title: str, text: str, why: str, uses: strs }) },
    check: strs,
  },
  required: ["error", "idea", "theory", "example", "steps", "check"],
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
    return { ...t, id };
  });
  theory.forEach((t) => { if (!ren.has(t.id)) ren.set(t.id, t.id); });
  const ref = (u: string) => ren.get(u) || ren.get(u.replace(/\D/g, "")) || "";
  const steps = recs(o.steps)
    .map((t) => ({ title: s(t.title), text: s(t.text), why: s(t.why), uses: [...new Set(list(t.uses).map(ref).filter(Boolean))] }))
    .filter((t) => t.text);
  if (!theory.length && !steps.length) return null;
  return { idea: s(o.idea), theory, example: s(o.example), steps, check: list(o.check) };
}

// Steps that break the coverage rule (no Teorija item named).
export const unlinked = (w: StepWork) => w.steps.filter((t) => !t.uses.length).length;

export const refWord = (n: number) => (n > 1 ? "taisykles" : "taisyklę");
const refLine = (uses: string[]) => (uses.length ? ` *(naudojam ${uses.join(", ")} ${refWord(uses.length)})*` : "");

// The teaching as Markdown, for Copy, the Notebook and the tutor chat.
export function workToMd(w: StepWork): string {
  return [
    w.idea,
    "",
    "**Teorija**",
    w.theory.map((t) => `${t.id}. **${t.name}** – ${t.what}\n   - *Kada naudoti:* ${t.when}\n   - *Pvz.:* ${t.example}`).join("\n"),
    "",
    `**Labai paprastas pavyzdys:** ${w.example}`,
    "",
    w.steps.map((t, i) => `${i + 1}. ${t.title ? `**${t.title}:** ` : ""}${t.text}${t.why ? ` – ${t.why}` : ""}${refLine(t.uses)}`).join("\n"),
    "",
    w.check.length ? "**Patikra**\n" + w.check.map((c) => `- ${c}`).join("\n") : "",
  ].join("\n").trim();
}
