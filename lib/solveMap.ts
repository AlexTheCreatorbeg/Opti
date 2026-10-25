// Solve Map: a maths exercise as a graph of bubbles, like Obsidian's graph view.
// The exercise's condition sits above the map. One merged METHOD (main formulas and
// a general solution for every part) is the bubble in the middle; opening it splits
// it into the special cases, each with its own extra theory and extra solution. The
// parts hang off the method or their case, holding only the answer to check against.
// Claude returns it as JSON (see solveMapPrompt); SolveMap.tsx draws it.

import { PART_HEAD } from "./solveParts";

export interface MapStep { id: string; label: string; text: string }
export interface MapCase { id: string; label: string; step: string; when: string; theory: string; steps: string[] }
export interface MapPart { id: string; label: string; case: string; key: string; answer: string }
export interface SolveMap {
  title: string;
  exercise: string; // the condition, as written, with LaTeX
  method: { label: string; idea: string; formulas: string[] };
  steps: MapStep[];
  cases: MapCase[];
  parts: MapPart[];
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
    method: obj({ label: str, idea: str, formulas: strs }),
    steps: { type: "array", items: obj({ id: str, label: str, text: str }) },
    cases: { type: "array", items: obj({ id: str, label: str, step: str, when: str, theory: str, steps: strs }) },
    parts: { type: "array", items: obj({ id: str, label: str, case: str, key: str, answer: str }) },
  },
  required: ["error", "title", "exercise", "method", "steps", "cases", "parts"],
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
  const steps = uniq(recs(o.steps).map((t, i) => ({ id: s(t.id) || "s" + (i + 1), label: s(t.label), text: s(t.text) })).filter((t) => t.label || t.text))
    .map((t) => ({ ...t, label: t.label || plain(t.text).slice(0, 40) }));
  const stepIds = new Set(steps.map((t) => t.id));
  const cases = uniq(recs(o.cases).map((c) => ({ id: s(c.id), label: s(c.label), step: s(c.step), when: s(c.when), theory: s(c.theory), steps: list(c.steps) })))
    .filter((c) => c.label && (c.theory || c.steps.length))
    .map((c) => ({ ...c, step: stepIds.has(c.step) ? c.step : "" }));
  const caseIds = new Set(cases.map((c) => c.id));
  const parts = uniq(recs(o.parts).map((p, i) => ({ id: s(p.id) || String.fromCharCode(97 + i), label: s(p.label), case: s(p.case), key: s(p.key), answer: s(p.answer) })))
    .filter((p) => p.label || p.answer)
    .map((p) => ({ ...p, case: caseIds.has(p.case) ? p.case : "" }));
  if (!steps.length && !parts.length) return null;
  return {
    title: s(o.title) || "Solve map",
    exercise: s(o.exercise),
    method: { label: s(m.label) || "Metodas", idea: s(m.idea), formulas: list(m.formulas) },
    steps,
    cases,
    parts,
  };
}

// One map per exercise: picking several exercises gives several maps. map is null
// while Claude writes it; err says why there is none.
// exercise: the condition from Notion, shown before the map is ready.
export interface MapSlot { task: string; exercise?: string; map: SolveMap | null; err?: string }

// Saved maps as slots. Results saved before one map per exercise hold a single map.
export function cleanSlots(x: unknown, task: string): MapSlot[] {
  const raw = Array.isArray(x) ? x.map((r) => ({ task: s(rec(r).task) || task, map: cleanMap(rec(r).map) })) : [{ task, map: cleanMap(x) }];
  return raw.filter((r): r is MapSlot => !!r.map);
}

const numbered = (steps: string[]) => steps.map((x, i) => `${i + 1}. ${x}`).join("\n");

// The maps as one ordinary Solve answer, an "## exercise" heading over each when there are several.
export function mapsToMd(slots: MapSlot[]): string {
  const done = slots.filter((x) => x.map);
  return done.length === 1 ? mapToMd(done[0].map!) : done.map((x) => `## ${x.task}\n\n${mapToMd(x.map!)}`).join("\n\n");
}

// The map as an ordinary Solve answer, so Copy, the Notebook and the formulas
// offer (extractTheory reads part 1) work as they do for every other solution.
export function mapToMd(m: SolveMap): string {
  const cases = m.cases.map((c) => `### ${c.label}\n${c.when ? `*${c.when}*\n\n` : ""}${c.theory}${c.steps.length ? "\n\n" + numbered(c.steps) : ""}`).join("\n\n");
  return [
    PART_HEAD.exercise,
    m.exercise || m.parts.map((p) => p.label).join("\n\n"),
    "",
    PART_HEAD.formulas,
    `### ${m.method.label}`,
    m.method.idea,
    "",
    m.method.formulas.map((f) => `- ${f}`).join("\n"),
    "",
    m.steps.map((t, i) => `${i + 1}. **${t.label}**: ${t.text}`).join("\n"),
    cases ? "\n" + cases : "",
    "",
    "**2. Practice hints**",
    m.parts.map((p) => `- **${p.label}**: ${p.case ? m.cases.find((c) => c.id === p.case)?.label || "" : m.method.label}`).join("\n"),
    "",
    PART_HEAD.solution,
    m.parts.map((p) => `### ${p.label}\n${p.key}\n\n**Atsakymas:** ${p.answer}`).join("\n\n"),
  ].join("\n");
}
