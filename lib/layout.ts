// The Solve workspace: four blocks (Exercise, Key formulas, Practice, Full solution)
// placed in the slots of a template. The student can swap blocks between slots,
// and save an arrangement as their default (Settings).

import type { PartKey } from "./solveParts";
import { KEYS, lsGet, lsSet } from "./storage";

export type TemplateKey = "focus" | "grid" | "columns" | "stack";

// Each template has four slots, filled in order by the layout's blocks.
// `areas` is a CSS grid-template-areas value using the slot names a, b, c, d.
export const TEMPLATES: { key: TemplateKey; name: string; desc: string; areas: string; cols: string; rows: string }[] = [
  { key: "focus", name: "Focus", desc: "Exercise on the left, the solution big on the right, formulas along the bottom", areas: '"a b b" "a b b" "a c c" "d d d"', cols: "minmax(0,1fr) minmax(0,1fr) minmax(0,1fr)", rows: "1fr 1fr 1fr minmax(0,.8fr)" },
  { key: "grid", name: "Grid", desc: "Four equal blocks, two by two", areas: '"a b" "c d"', cols: "minmax(0,1fr) minmax(0,1fr)", rows: "1fr 1fr" },
  { key: "columns", name: "Columns", desc: "Four columns side by side, for a wide screen", areas: '"a b c d"', cols: "repeat(4,minmax(0,1fr))", rows: "1fr" },
  { key: "stack", name: "Stack", desc: "One block under another, like a page", areas: '"a" "b" "c" "d"', cols: "minmax(0,1fr)", rows: "auto" },
];
export const SLOTS = ["a", "b", "c", "d"] as const;

// Track sizes the student dragged a template to: fr weights, except Stack's rows,
// which are heights in px (Stack scrolls, so its blocks keep their own height).
export interface Sizes { cols: number[]; rows: number[] }

export interface Layout {
  template: TemplateKey;
  order: PartKey[]; // order[i] sits in SLOTS[i]
  sizes?: Partial<Record<TemplateKey, Sizes>>;
}

export const DEFAULT_LAYOUT: Layout = { template: "focus", order: ["exercise", "solution", "practice", "formulas"] };

export const templateOf = (k: TemplateKey) => TEMPLATES.find((t) => t.key === k) || TEMPLATES[0];

// The grid of a template, from its areas: rows of slot names.
const gridOf = (areas: string) => (areas.match(/"[^"]*"/g) || []).map((r) => r.slice(1, -1).trim().split(/\s+/));

// Where each slot sits: its first and last column and row (0-based, inclusive).
export function slotBoxes(k: TemplateKey) {
  const g = gridOf(templateOf(k).areas);
  return SLOTS.map((s) => {
    const cells = g.flatMap((row, r) => row.map((x, c) => (x === s ? [r, c] : null)).filter((x): x is number[] => !!x));
    return { r0: Math.min(...cells.map((x) => x[0])), r1: Math.max(...cells.map((x) => x[0])), c0: Math.min(...cells.map((x) => x[1])), c1: Math.max(...cells.map((x) => x[1])) };
  });
}

export const trackCount = (k: TemplateKey) => {
  const g = gridOf(templateOf(k).areas);
  return { cols: g[0]?.length || 1, rows: g.length };
};

// The grid's columns and rows for a template, with any sizes the student dragged.
export function tracks(l: Layout) {
  const t = templateOf(l.template);
  const s = l.sizes?.[t.key];
  if (!s) return { cols: t.cols, rows: t.rows };
  const fr = (n: number) => `minmax(0,${+n.toFixed(4)}fr)`;
  return { cols: s.cols.map(fr).join(" "), rows: s.rows.map(t.key === "stack" ? (n) => Math.round(n) + "px" : fr).join(" ") };
}

export const sameLayout = (a: Layout, b: Layout) =>
  a.template === b.template && a.order.join() === b.order.join() && JSON.stringify(a.sizes?.[a.template] || null) === JSON.stringify(b.sizes?.[b.template] || null);

export const swapBlocks = (l: Layout, a: PartKey, b: PartKey): Layout => ({
  ...l,
  order: l.order.map((k) => (k === a ? b : k === b ? a : k)),
});


// How Solve and Learn ask Claude. Faster settings write the parts at the same time
// with less thinking; Thorough writes one answer with the most thinking.
export type Speed = "fastest" | "fast" | "thorough";
export const SPEEDS: { key: Speed; name: string; desc: string }[] = [
  { key: "fastest", name: "Fastest", desc: "All parts written at once with light thinking. Best for simple tasks." },
  { key: "fast", name: "Fast", desc: "All parts written at once. A good balance for most homework." },
  { key: "thorough", name: "Thorough", desc: "One answer with the deepest thinking, part by part. Slowest, for hard tasks." },
];
export const loadSpeed = (): Speed => {
  const v = lsGet<string>(KEYS.speed, "fast");
  return v === "fastest" || v === "thorough" ? v : "fast";
};
export const saveSpeed = (s: Speed) => lsSet(KEYS.speed, s);
