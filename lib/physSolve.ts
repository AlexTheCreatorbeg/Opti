// Physics Solve: a physics exercise solved the way the Lithuanian textbook and the
// student's notebook do it: Duota (the given quantities, converted to SI), a line,
// what to find "– ?", then Sprendimas (formula, rearranged, numbers with units) and
// Atsakymas. It comes in four parts: a really simple example of the same kind, the
// main formulas explained symbol by symbol, a lesson on finding the physical
// quantities (fizikiniai dydžiai) in the exercise text, and the full solution. Every
// solution has a picture: a sketch of the situation and, where it fits, a graph.
// Claude returns it as JSON (see physSolvePrompt); PhysSolve.tsx draws it.

import { PART_HEAD } from "./solveParts";
import { joinWhole } from "./solveMap";

// One line of Duota: "$v = 270\ \text{km/h} = \frac{270\cdot1000}{3600}\ \text{m/s} = 75\ \text{m/s}$".
// sym, value and si are LaTeX without dollar signs; si is "" when value is already in SI.
export interface PhysQty { sym: string; value: string; si: string }
export interface PhysStep { part: string; text: string; tex: string } // part: "a" etc, "" for every part
export interface PhysWorked { given: PhysQty[]; find: string[]; axis: string; steps: PhysStep[]; answer: string }
export interface PhysFormula { tex: string; name: string; meaning: string; symbols: { sym: string; name: string; unit: string }[]; example: string }
// role: given (a number in the text), hidden (said in words, e.g. "paleido iš rankų" → v0 = 0),
// constant (from tables, e.g. g), find (what is asked)
export type QtyRole = "given" | "hidden" | "constant" | "find";
export interface PhysFound { phrase: string; role: QtyRole; name: string; sym: string; value: string; si: string; how: string }
export interface PhysPoint { x: number; y: number }
export interface PhysScheme {
  xLabel: string; // "" for no axis
  yLabel: string;
  bodies: { id: string; label: string; x: number; y: number }[];
  vectors: { body: string; label: string; angle: number; size: number }[]; // angle in degrees, 0 = right, 90 = up
  spans: { x1: number; y1: number; x2: number; y2: number; label: string }[]; // distances, heights
  lines: { x1: number; y1: number; x2: number; y2: number; label: string }[]; // the ground, a slope, a road
}
export interface PhysGraph {
  title: string;
  xLabel: string;
  yLabel: string;
  lines: { label: string; points: PhysPoint[] }[];
  marks: { x: number; y: number; label: string }[];
}
export interface PhysSolution {
  title: string;
  exercise: string; // the condition, without the parts
  parts: { id: string; label: string; text: string; answer: string }[];
  example: PhysWorked & { text: string };
  formulas: PhysFormula[];
  quantities: { tips: string[]; items: PhysFound[] };
  solution: PhysWorked;
  diagram: { caption: string; scheme: PhysScheme; graph: PhysGraph };
}

const str = { type: "string" } as const;
const num = { type: "number" } as const;
const strs = { type: "array", items: str } as const;
const obj = (props: Record<string, unknown>) => ({
  type: "object",
  properties: props,
  required: Object.keys(props),
  additionalProperties: false,
}) as const;
const arr = (props: Record<string, unknown>) => ({ type: "array", items: obj(props) }) as const;
const qty = { sym: str, value: str, si: str };
const worked = { given: arr(qty), find: strs, axis: str, steps: arr({ part: str, text: str, tex: str }), answer: str };

// "error" is null unless the photo can't be read; structured output needs every key present.
export const PHYS_SOLVE_SCHEMA = {
  type: "object",
  properties: {
    error: { type: ["string", "null"] },
    title: str,
    exercise: str,
    parts: arr({ id: str, label: str, text: str, answer: str }),
    example: obj({ text: str, ...worked }),
    formulas: arr({ tex: str, name: str, meaning: str, symbols: arr({ sym: str, name: str, unit: str }), example: str }),
    quantities: obj({ tips: strs, items: arr({ phrase: str, role: { type: "string", enum: ["given", "hidden", "constant", "find"] }, name: str, sym: str, value: str, si: str, how: str }) }),
    solution: obj(worked),
    diagram: obj({
      caption: str,
      scheme: obj({
        xLabel: str,
        yLabel: str,
        bodies: arr({ id: str, label: str, x: num, y: num }),
        vectors: arr({ body: str, label: str, angle: num, size: num }),
        spans: arr({ x1: num, y1: num, x2: num, y2: num, label: str }),
        lines: arr({ x1: num, y1: num, x2: num, y2: num, label: str }),
      }),
      graph: obj({ title: str, xLabel: str, yLabel: str, lines: arr({ label: str, points: arr({ x: num, y: num }) }), marks: arr({ x: num, y: num, label: str }) }),
    }),
  },
  required: ["error", "title", "exercise", "parts", "example", "formulas", "quantities", "solution", "diagram"],
  additionalProperties: false,
} as const;

// One answer with everything was too big a JSON shape for Claude (and slow), so a
// physics solution is written as four smaller answers at the same time, each with
// its own part of the schema, and joined in the browser (see runPhys in Opti.tsx).
export type PhysSection = "core" | "work" | "scheme" | "graph";
const D = PHYS_SOLVE_SCHEMA.properties.diagram.properties;
const SECTION_PROPS: Record<PhysSection, Record<string, unknown>> = {
  core: pick(["title", "exercise", "parts", "example", "formulas"]),
  work: pick(["quantities", "solution"]),
  scheme: { diagram: obj({ caption: D.caption, scheme: D.scheme }) },
  graph: { diagram: obj({ graph: D.graph }) },
};
function pick(keys: (keyof typeof PHYS_SOLVE_SCHEMA.properties)[]) {
  return Object.fromEntries(keys.map((k) => [k, PHYS_SOLVE_SCHEMA.properties[k]]));
}
export const PHYS_SECTIONS: Record<PhysSection, string> = {
  core: '"title", "exercise", "parts" (with their answers), the simple "example" and the "formulas"',
  work: 'the "quantities" lesson and the full "solution"',
  scheme: 'the diagram\'s "caption" and "scheme" (the sketch of the situation); work out the numbers it needs yourself',
  graph: 'the diagram\'s "graph"; work out the numbers it needs yourself. If no graph makes sense, return empty "lines" and "marks"',
};
export const physSchema = (sec: PhysSection) => ({
  type: "object",
  properties: { error: PHYS_SOLVE_SCHEMA.properties.error, ...SECTION_PROPS[sec] },
  required: ["error", ...Object.keys(SECTION_PROPS[sec])],
  additionalProperties: false,
});
// The sections' answers as one solution object (the diagram comes in two halves).
export function joinSections(parts: Record<string, unknown>[]) {
  const out: Record<string, unknown> = {};
  for (const p of parts) for (const [k, v] of Object.entries(p)) out[k] = k === "diagram" ? { ...(out.diagram as object), ...(v as object) } : v;
  return out;
}

type Rec = Record<string, unknown>;
const s = (x: unknown) => (typeof x === "string" ? x.trim() : "");
const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
const list = (x: unknown) => (Array.isArray(x) ? x.map(s).filter(Boolean) : []);
const recs = (x: unknown) => (Array.isArray(x) ? x : []).map((r) => (r && typeof r === "object" ? r : {}) as Rec);
const rec = (x: unknown) => (x && typeof x === "object" ? x : {}) as Rec;
// The maths-only fields are written without dollar signs; drop any Claude added anyway.
const tex = (x: unknown) => s(x).replace(/^\$+|\$+$/g, "").trim();
const ROLES: QtyRole[] = ["given", "hidden", "constant", "find"];

function cleanWorked(x: unknown): PhysWorked {
  const o = rec(x);
  return {
    given: recs(o.given).map((q) => ({ sym: tex(q.sym), value: tex(q.value), si: tex(q.si) })).filter((q) => q.sym),
    find: list(o.find).map((f) => f.replace(/^\$+|\$+$/g, "")),
    axis: s(o.axis),
    steps: recs(o.steps).map((t) => ({ part: s(t.part).replace(/\)$/, ""), text: s(t.text), tex: tex(t.tex) })).filter((t) => t.text || t.tex),
    answer: s(o.answer),
  };
}

const xy = <T extends string>(r: Rec, keys: T[]) => {
  const out = {} as Record<T, number>;
  for (const k of keys) {
    const v = n(r[k]);
    if (v == null) return null;
    out[k] = v;
  }
  return out;
};

function cleanScheme(x: unknown): PhysScheme {
  const o = rec(x);
  const bodies = recs(o.bodies).flatMap((b) => { const p = xy(b, ["x", "y"]); return p ? [{ id: s(b.id), label: s(b.label), ...p }] : []; });
  const ids = new Set(bodies.map((b) => b.id));
  return {
    xLabel: s(o.xLabel),
    yLabel: s(o.yLabel),
    bodies,
    vectors: recs(o.vectors).flatMap((v) => (ids.has(s(v.body)) && n(v.angle) != null ? [{ body: s(v.body), label: s(v.label), angle: n(v.angle)!, size: Math.min(2.5, Math.max(0.4, n(v.size) || 1)) }] : [])),
    spans: recs(o.spans).flatMap((t) => { const p = xy(t, ["x1", "y1", "x2", "y2"]); return p ? [{ ...p, label: s(t.label) }] : []; }),
    lines: recs(o.lines).flatMap((t) => { const p = xy(t, ["x1", "y1", "x2", "y2"]); return p ? [{ ...p, label: s(t.label) }] : []; }),
  };
}

function cleanGraph(x: unknown): PhysGraph {
  const o = rec(x);
  return {
    title: s(o.title),
    xLabel: s(o.xLabel),
    yLabel: s(o.yLabel),
    lines: recs(o.lines)
      .map((l) => ({ label: s(l.label), points: recs(l.points).flatMap((p) => { const q = xy(p, ["x", "y"]); return q ? [q] : []; }).sort((a, b) => a.x - b.x) }))
      .filter((l) => l.points.length > 1),
    marks: recs(o.marks).flatMap((m) => { const p = xy(m, ["x", "y"]); return p ? [{ ...p, label: s(m.label) }] : []; }),
  };
}

export const hasScheme = (d: PhysScheme) => d.bodies.length + d.lines.length + d.spans.length > 0;
export const hasGraph = (g: PhysGraph) => g.lines.length > 0;

// Whatever came back (or was saved), as a usable solution. Null when there is nothing to show.
export function cleanPhys(x: unknown): PhysSolution | null {
  const o = rec(x);
  const ex = rec(o.example);
  const q = rec(o.quantities);
  const d = rec(o.diagram);
  const solution = cleanWorked(o.solution);
  if (!solution.steps.length && !solution.given.length) return null;
  return {
    title: s(o.title) || "Physics",
    exercise: s(o.exercise),
    parts: recs(o.parts).map((p, i) => ({ id: s(p.id) || String.fromCharCode(97 + i), label: s(p.label) || String.fromCharCode(97 + i) + ")", text: s(p.text), answer: s(p.answer) })).filter((p) => p.text || p.answer),
    example: { text: s(ex.text), ...cleanWorked(ex) },
    formulas: recs(o.formulas).map((f) => ({ tex: tex(f.tex), name: s(f.name), meaning: s(f.meaning), symbols: recs(f.symbols).map((y) => ({ sym: tex(y.sym), name: s(y.name), unit: s(y.unit) })).filter((y) => y.sym), example: s(f.example) })).filter((f) => f.tex),
    quantities: {
      tips: list(q.tips),
      items: recs(q.items).map((i) => ({ phrase: s(i.phrase), role: (ROLES.includes(i.role as QtyRole) ? i.role : "given") as QtyRole, name: s(i.name), sym: tex(i.sym), value: tex(i.value), si: tex(i.si), how: s(i.how) })).filter((i) => i.sym),
    },
    solution,
    diagram: { caption: s(d.caption), scheme: cleanScheme(d.scheme), graph: cleanGraph(d.graph) },
  };
}

// An exercise without written parts as one whole: no "a)" on the exercise, the steps
// or the answer. Only for a solution of a whole exercise (not of a few of its parts).
export function wholePhys(p: PhysSolution): PhysSolution {
  if (p.parts.length > 1) return p;
  const noA = (t: string) => t.replace(/^\s*\**\s*a\)\s*\**\s*/, "");
  const flat = (w: PhysWorked) => ({ ...w, steps: w.steps.map((t) => ({ ...t, part: "" })), answer: noA(w.answer) });
  return { ...p, exercise: joinWhole(p.exercise, p.parts[0]?.text || ""), parts: [], solution: flat(p.solution), example: { ...p.example, ...flat(p.example) } };
}

// ---------- Reading a big exercise first, so it can be solved in small pieces ----------
// A long exercise in one request can be too much for Claude to answer in time. So Opti
// first reads the material into its separate exercises and their parts (a small, quick
// answer), then solves every exercise a few parts at a time, side by side.

export interface PhysExercise { label: string; condition: string; parts: { label: string; text: string }[] }

export const PHYS_SPLIT_SCHEMA = {
  type: "object",
  properties: {
    exercises: arr({ label: str, condition: str, parts: arr({ label: str, text: str }) }),
  },
  required: ["exercises"],
  additionalProperties: false,
} as const;

export function cleanSplit(x: unknown): PhysExercise[] {
  return recs(rec(x).exercises)
    .map((e) => ({
      label: s(e.label),
      condition: s(e.condition),
      parts: recs(e.parts).map((p, i) => ({ label: (s(p.label) || String.fromCharCode(97 + i)).replace(/\)?$/, ")"), text: s(p.text) })).filter((p) => p.text),
    }))
    .filter((e) => e.condition || e.parts.length);
}

// How many parts one request solves. Two keep each answer short enough to finish quickly.
export const PARTS_PER_SOLVE = 2;
export function chunkParts<T>(parts: T[]): T[][] {
  if (!parts.length) return [[]];
  const out: T[][] = [];
  for (let i = 0; i < parts.length; i += PARTS_PER_SOLVE) out.push(parts.slice(i, i + PARTS_PER_SOLVE));
  return out;
}

// One solution per exercise (or per few parts of a big one), like the maths Solve Map.
// sol is null while Claude writes it.
export interface PhysSlot { task: string; exercise?: string; sol: PhysSolution | null; err?: string }

export function cleanPhysSlots(x: unknown, task: string): PhysSlot[] {
  const raw = (Array.isArray(x) ? x : []).map((r) => ({ task: s(rec(r).task) || task, sol: cleanPhys(rec(r).sol) }));
  return raw.filter((r): r is PhysSlot => !!r.sol);
}

// A Duota line in LaTeX: "v = 270 km/h = … = 75 m/s".
export const qtyTex = (q: PhysQty) => [q.sym, q.value, q.si].filter(Boolean).join(" = ");
export const findTex = (f: string[]) => (f.length ? `$${f.join(",\\ ")}$ – ?` : "");

function workedMd(w: PhysWorked, lt: boolean) {
  let part = "";
  const steps = w.steps.map((t) => {
    const head = t.part && t.part !== part ? `**${t.part})**\n` : "";
    part = t.part || part;
    return head + [t.text, t.tex ? `$$${t.tex}$$` : ""].filter(Boolean).join("\n");
  });
  return [
    `**${lt ? "Duota" : "Given"}:**`,
    w.given.map((q) => `- $${qtyTex(q)}$`).join("\n"),
    "",
    findTex(w.find),
    "",
    `**${lt ? "Sprendimas" : "Solution"}**`,
    w.axis,
    "",
    steps.join("\n\n"),
    "",
    `**${lt ? "Atsakymas" : "Answer"}:** ${w.answer}`,
  ].join("\n");
}

// The solutions as one ordinary Solve answer, an "## exercise" heading over each when there are several.
export function physSlotsToMd(slots: PhysSlot[], lt = true): string {
  const done = slots.filter((x) => x.sol);
  return done.length === 1 ? physToMd(done[0].sol!, lt) : done.map((x) => `## ${x.task}\n\n${physToMd(x.sol!, lt)}`).join("\n\n");
}

// The solution as an ordinary Solve answer, so Copy, the Notebook and the formulas
// offer (extractTheory reads part 1) work as they do for every other solution.
export function physToMd(p: PhysSolution, lt = true): string {
  return [
    PART_HEAD.exercise,
    [p.exercise, ...p.parts.map((x) => `**${x.label}** ${x.text}`)].filter(Boolean).join("\n\n"),
    "",
    PART_HEAD.formulas,
    p.formulas.map((f) => `- $${f.tex}$ – ${f.name}${f.meaning ? `: ${f.meaning}` : ""}${f.symbols.length ? "\n  " + f.symbols.map((y) => `$${y.sym}$ – ${y.name}${y.unit ? ` (${y.unit})` : ""}`).join("; ") : ""}`).join("\n"),
    "",
    PART_HEAD.practice,
    p.example.text,
    "",
    workedMd(p.example, lt),
    "",
    PART_HEAD.solution,
    p.quantities.items.length ? p.quantities.items.map((i) => `- „${i.phrase}" → $${[i.sym, i.value].filter(Boolean).join(" = ")}$${i.how ? ` (${i.how})` : ""}`).join("\n") + "\n" : "",
    workedMd(p.solution, lt),
  ].join("\n");
}
