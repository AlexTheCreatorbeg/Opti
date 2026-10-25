// Solve Map: a maths solution as a graph. One general method for the whole
// exercise, a case for each part, and shared theory nodes the parts link to.
// Claude returns it as JSON (see solveMapPrompt); SolveMap.tsx draws it.

import { PART_HEAD } from "./solveParts";

export interface MapPart { id: string; label: string; hint: string; steps: string[]; answer: string; theory: string[] }
export interface MapTheory { id: string; label: string; text: string }
export interface SolveMap {
  title: string;
  general: { label: string; idea: string; steps: string[] };
  parts: MapPart[];
  theory: MapTheory[];
}

const str = { type: "string" } as const;
const strs = { type: "array", items: str } as const;

// "error" is null unless the photo can't be read; structured output needs every key present.
export const SOLVE_MAP_SCHEMA = {
  type: "object",
  properties: {
    error: { type: ["string", "null"] },
    title: str,
    general: {
      type: "object",
      properties: { label: str, idea: str, steps: strs },
      required: ["label", "idea", "steps"],
      additionalProperties: false,
    },
    parts: {
      type: "array",
      items: {
        type: "object",
        properties: { id: str, label: str, hint: str, steps: strs, answer: str, theory: strs },
        required: ["id", "label", "hint", "steps", "answer", "theory"],
        additionalProperties: false,
      },
    },
    theory: {
      type: "array",
      items: {
        type: "object",
        properties: { id: str, label: str, text: str },
        required: ["id", "label", "text"],
        additionalProperties: false,
      },
    },
  },
  required: ["error", "title", "general", "parts", "theory"],
  additionalProperties: false,
} as const;

const s = (x: unknown) => (typeof x === "string" ? x.trim() : "");
const list = (x: unknown) => (Array.isArray(x) ? x.map(s).filter(Boolean) : []);

// Whatever came back (or was saved), as a usable map: unique ids, links only to
// theory that exists. Null when there is nothing to draw.
export function cleanMap(x: unknown): SolveMap | null {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const g = (o.general && typeof o.general === "object" ? o.general : {}) as Record<string, unknown>;
  const seen = new Set<string>();
  const theory = (Array.isArray(o.theory) ? o.theory : [])
    .map((t: Record<string, unknown>) => ({ id: s(t?.id), label: s(t?.label), text: s(t?.text) }))
    .filter((t) => t.id && t.label && !seen.has(t.id) && seen.add(t.id));
  const ids = new Set(theory.map((t) => t.id));
  const pseen = new Set<string>();
  const parts = (Array.isArray(o.parts) ? o.parts : [])
    .map((p: Record<string, unknown>, i: number) => ({
      id: s(p?.id) || String.fromCharCode(97 + i),
      label: s(p?.label),
      hint: s(p?.hint),
      steps: list(p?.steps),
      answer: s(p?.answer),
      theory: [...new Set(list(p?.theory).filter((id) => ids.has(id)))],
    }))
    .filter((p) => (p.label || p.steps.length || p.answer) && !pseen.has(p.id) && pseen.add(p.id));
  if (!parts.length) return null;
  return {
    title: s(o.title) || "Solve map",
    general: { label: s(g.label) || "Bendras sprendimas", idea: s(g.idea), steps: list(g.steps) },
    parts,
    theory,
  };
}

const numbered = (steps: string[]) => steps.map((x, i) => `${i + 1}. ${x}`).join("\n");

// The map as an ordinary Solve answer, so Copy, the Notebook and the formulas
// offer (extractTheory reads part 1) work as they do for every other solution.
export function mapToMd(m: SolveMap): string {
  const theory = m.theory.map((t) => `**${t.label}**: ${t.text}`).join("\n\n");
  return [
    PART_HEAD.exercise,
    m.parts.map((p) => p.label).join("\n\n"),
    "",
    PART_HEAD.formulas,
    `### ${m.general.label}`,
    m.general.idea,
    "",
    numbered(m.general.steps),
    theory ? "\n### Teorija\n" + theory : "",
    "",
    "**2. Practice hints**",
    m.parts.map((p) => `- **${p.label}**: ${p.hint}`).join("\n"),
    "",
    PART_HEAD.solution,
    m.parts.map((p) => `### ${p.label}\n${numbered(p.steps)}\n\n**Atsakymas:** ${p.answer}`).join("\n\n"),
  ].join("\n");
}
