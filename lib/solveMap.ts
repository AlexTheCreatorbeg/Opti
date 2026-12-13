// Solve Map: a maths exercise as a graph of bubbles, like Obsidian's graph view.
// The exercise sits above the map: its condition, then each part in its own block.
// One merged METHOD is the "General solution" bubble in the middle. Opening it shows
// the teaching (lib/stepWork.ts: the main theory, every rule used, a really simple
// example with every step explained) and a picture when one helps (lib/mathDiagram.ts),
// and splits it into the special cases, each with only its extra theory and what changes
// from the main solution. The parts hang off the method or their case, holding only the
// answer to check against.
// Claude returns it as JSON (see solveMapPrompt); SolveMap.tsx draws it.

import { cleanWork, workToMd, type StepWork } from "./stepWork";
import { cleanDiagram, type MathDiagram } from "./mathDiagram";

// The headings of a Solve map copied as Markdown.
const PART_HEAD = { exercise: "**Task**:", formulas: "**1. Key formulas**", solution: "**3. Full solution**" };

// text: what to do, with the formula (and its result when there is one); why: one short
// explanation, shown in the Short solution. example: this step in the simple example (older maps only).
export interface MapStep { id: string; label: string; text: string; why: string; example: string }
// steps: only what changes from the main solution (older maps: the rest of the path)
export interface MapCase { id: string; label: string; step: string; when: string; theory: string; steps: string[] }
// Every formula of the topic, to open and learn from (the Formulas view). used: this
// exercise needs it.
export interface MapFormula { name: string; tex: string; when: string; used: boolean }
export interface MapPart { id: string; label: string; text: string; case: string; key: string; answer: string } // label: "a)", text: the part as written
export interface SolveMap {
  title: string;
  exercise: string; // the condition, as written, with LaTeX, without the parts
  // Older maps only (now in lib/stepWork.ts): example, a really simple exercise of the
  // same kind, exampleSteps: it solved the easy way, idea: the main theory, formulas.
  method: { label: string; example: string; exampleSteps: string[]; idea: string; formulas: string[] };
  steps: MapStep[];
  cases: MapCase[];
  parts: MapPart[];
  formulas: MapFormula[]; // empty in maps saved before the Formulas view
}

const str = { type: "string" } as const;
const strs = { type: "array", items: str } as const;
const obj = (props: Record<string, unknown>) => ({
  type: "object",
  properties: props,
  required: Object.keys(props),
  additionalProperties: false,
}) as const;

// "error" is null unless the photo can't be read; structured output needs every key present.
export const SOLVE_MAP_SCHEMA = {
  type: "object",
  properties: {
    error: { type: ["string", "null"] },
    title: str,
    exercise: str,
    method: obj({ label: str }),
    steps: { type: "array", items: obj({ id: str, label: str, text: str, why: str }) },
    cases: { type: "array", items: obj({ id: str, label: str, step: str, when: str, theory: str, steps: strs }) },
    parts: { type: "array", items: obj({ id: str, label: str, text: str, case: str, key: str, answer: str }) },
    formulas: { type: "array", items: obj({ name: str, tex: str, when: str, used: { type: "boolean" } }) },
  },
  required: ["error", "title", "exercise", "method", "steps", "cases", "parts", "formulas"],
  additionalProperties: false,
} as const;

type Rec = Record<string, unknown>;
const s = (x: unknown) => (typeof x === "string" ? x.trim() : "");
const list = (x: unknown) => (Array.isArray(x) ? x.map(s).filter(Boolean) : []);
const recs = (x: unknown) => (Array.isArray(x) ? x : []).map((r) => (r && typeof r === "object" ? r : {}) as Rec);
const rec = (x: unknown) => (x && typeof x === "object" ? x : {}) as Rec;
const plain = (t: string) => t.replace(/\$([^$]*)\$/g, "$1").replace(/\\[a-z]+/gi, "").replace(/[{}]/g, "").trim();

// Maps saved before the graph view had one general method, parts with their own steps
// and shared theory. Read them as method, cases (the theory) and parts.
function fromOld(o: Rec): Rec {
  const g = rec(o.general);
  const steps = list(g.steps).map((t, i) => ({ id: "s" + (i + 1), label: plain(t).slice(0, 40), text: t }));
  const last = steps.length ? steps[steps.length - 1].id : "";
  const cases = recs(o.theory).map((t) => ({ id: s(t.id), label: s(t.label), step: last, when: "", theory: s(t.text), steps: [] }));
  const parts = recs(o.parts).map((p) => ({ id: s(p.id), label: s(p.label), case: list(p.theory)[0] || "", key: list(p.steps).slice(-1)[0] || "", answer: s(p.answer) }));
  return { title: o.title, method: { label: g.label, idea: g.idea }, steps, cases, parts };
}

// Whatever came back (or was saved), as a usable map: unique ids, and links only to
// steps and cases that exist. Null when there is nothing to draw.
export function cleanMap(x: unknown): SolveMap | null {
  let o = rec(x);
  if (!o.method && o.general) o = fromOld(o);
  const m = rec(o.method);
  const uniq = <T extends { id: string }>(xs: T[]) => {
    const seen = new Set<string>();
    return xs.filter((t) => t.id && !seen.has(t.id) && seen.add(t.id));
  };
  const steps = uniq(recs(o.steps).map((t, i) => ({ id: s(t.id) || "s" + (i + 1), label: s(t.label), text: s(t.text), why: s(t.why), example: s(t.example) })).filter((t) => t.label || t.text))
    .map((t) => ({ ...t, label: t.label || plain(t.text).slice(0, 40) }));
  const stepIds = new Set(steps.map((t) => t.id));
  const cases = uniq(recs(o.cases).map((c) => ({ id: s(c.id), label: s(c.label), step: s(c.step), when: s(c.when), theory: s(c.theory), steps: list(c.steps) })))
    .filter((c) => c.label && (c.theory || c.steps.length))
    .map((c) => ({ ...c, step: stepIds.has(c.step) ? c.step : "" }));
  const caseIds = new Set(cases.map((c) => c.id));
  const parts = uniq(recs(o.parts).map((p, i) => ({ id: s(p.id) || String.fromCharCode(97 + i), label: s(p.label), text: s(p.text), case: s(p.case), key: s(p.key), answer: s(p.answer) })))
    .filter((p) => p.label || p.text || p.answer)
    .map((p) => ({ ...p, label: p.label || p.id + ")" }))
    .map((p) => ({ ...p, case: caseIds.has(p.case) ? p.case : "" }));
  if (!steps.length && !parts.length) return null;
  const seenF = new Set<string>();
  const formulas = recs(o.formulas)
    .map((f) => ({ name: s(f.name), tex: s(f.tex), when: s(f.when), used: f.used === true }))
    .filter((f) => f.tex && !seenF.has(f.tex) && seenF.add(f.tex));
  // One part is no parts: the exercise is one whole, so it never shows as "a)".
  const whole = parts.length === 1;
  const exercise = whole ? joinWhole(s(o.exercise), parts[0].text) : s(o.exercise);
  if (whole) parts[0] = { ...parts[0], label: "", text: "" };
  return {
    title: s(o.title) || "Solve map",
    exercise,
    method: { label: s(m.label) || "Metodas", example: s(m.example), exampleSteps: list(m.exampleSteps), idea: s(m.idea), formulas: list(m.formulas) },
    steps,
    cases,
    parts,
    formulas,
  };
}

// The exercise's condition with the question of its only "part" added back, so an
// exercise without written parts reads as one whole.
export function joinWhole(condition: string, question: string): string {
  const q = question.trim();
  return !q || condition.includes(q) ? condition.trim() : [condition.trim(), q].filter(Boolean).join(" ");
}

// A whole exercise (no parts) has one part without a label.
export const isWhole = (parts: { label: string }[]) => parts.length === 1 && !parts[0].label;

// The exercise split into its condition and its parts ("a) …", "b) …" or "1) …"),
// for the exercise section while the map is still being written. A text with fewer
// than two parts in order stays whole.
export function splitExercise(text: string): { condition: string; parts: { label: string; text: string }[] } {
  const marks = [...text.matchAll(/(^|\s)([a-h]|[1-9])\)\s+/g)];
  const keep: RegExpMatchArray[] = [];
  for (const m of marks) {
    const want = keep.length ? String.fromCharCode(keep[keep.length - 1][2].charCodeAt(0) + 1) : null;
    if (want ? m[2] === want : m[2] === "a" || m[2] === "1") keep.push(m);
  }
  if (keep.length < 2) return { condition: text.trim(), parts: [] };
  const at = (m: RegExpMatchArray) => m.index! + m[1].length;
  return {
    condition: text.slice(0, at(keep[0])).trim(),
    parts: keep.map((m, i) => ({ label: m[2] + ")", text: text.slice(at(m) + m[0].length - m[1].length, i + 1 < keep.length ? at(keep[i + 1]) : undefined).trim() })),
  };
}

// One map per exercise: picking several exercises gives several maps. map is null
// while Claude writes it; err says why there is none.
// exercise: the condition from Notion, shown before the map is ready.
// work: the General solution's teaching (lib/stepWork.ts), diagram: its picture
// (lib/mathDiagram.ts), both written alongside the map; undefined while Claude writes
// them, null when there is none (workErr says why; no diagram means none was needed).
export interface MapSlot { task: string; exercise?: string; map: SolveMap | null; err?: string; work?: StepWork | null; workErr?: string; diagram?: MathDiagram | null }

// Saved maps as slots. Results saved before one map per exercise hold a single map.
export function cleanSlots(x: unknown, task: string): MapSlot[] {
  const raw: MapSlot[] = Array.isArray(x) ? x.map((r) => ({ task: s(rec(r).task) || task, map: cleanMap(rec(r).map), work: cleanWork(rec(r).work), diagram: cleanDiagram(rec(r).diagram) })) : [{ task, map: cleanMap(x), work: null, diagram: null }];
  return raw.filter((r) => !!r.map);
}

const numbered = (steps: string[]) => steps.map((x, i) => `${i + 1}. ${x}`).join("\n");

// The maps as one ordinary Solve answer, an "## exercise" heading over each when there are several.
export function mapsToMd(slots: MapSlot[]): string {
  const done = slots.filter((x) => x.map);
  const one = (x: MapSlot) => mapToMd(x.map!, x.work);
  return done.length === 1 ? one(done[0]) : done.map((x) => `## ${x.task}\n\n${one(x)}`).join("\n\n");
}

// The map as an ordinary Solve answer, so Copy, the Notebook and the formulas
// offer (extractTheory reads part 1) work as they do for every other solution.
export function mapToMd(m: SolveMap, work?: StepWork | null): string {
  const cases = m.cases.map((c) => `### ${c.label}\n${c.when ? `*${c.when}*\n\n` : ""}${c.theory}${c.steps.length ? "\n\n" + numbered(c.steps) : ""}`).join("\n\n");
  return [
    PART_HEAD.exercise,
    [m.exercise, ...m.parts.filter((p) => p.label || p.text).map((p) => `**${p.label}** ${p.text}`)].filter(Boolean).join("\n\n"),
    "",
    PART_HEAD.formulas,
    `### ${m.method.label}`,
    work ? workToMd(work) + "\n" : "",
    !work && m.method.example ? `**Paprastas pavyzdys:** ${m.method.example}\n\n${numbered(m.method.exampleSteps)}\n` : "",
    work ? "" : m.method.idea,
    "",
    m.method.formulas.map((f) => `- ${f}`).join("\n"),
    "",
    "**Trumpas sprendimas**",
    m.steps.map((t, i) => `${i + 1}. **${t.label}**: ${t.text}${t.why ? ` – ${t.why}` : ""}`).join("\n"),
    m.formulas.length ? "\n**Formulės**\n" + m.formulas.map((f) => `- ${f.name}: ${f.tex}${f.when ? ` (${f.when})` : ""}`).join("\n") : "",
    cases ? "\n" + cases : "",
    "",
    "**2. Practice hints**",
    m.parts.map((p) => `- ${p.label ? `**${p.label}**: ` : ""}${p.case ? m.cases.find((c) => c.id === p.case)?.label || "" : m.method.label}`).join("\n"),
    "",
    PART_HEAD.solution,
    m.parts.map((p) => `${p.label ? `### ${p.label}\n` : ""}${p.key}\n\n**Atsakymas:** ${p.answer}`).join("\n\n"),
  ].join("\n");
}
