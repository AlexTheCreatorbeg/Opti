// A picture for a maths Solve Map, drawn only when it helps: a function's graph, or a
// figure (geometry, trigonometry, the unit circle, vectors, coordinates). Claude decides
// whether one is needed (see mathDiagramPrompt for the rules) and gives the numbers;
// SolveMap.tsx draws it in the General solution panel.
// Written next to the map as its own small request.


export interface FigPoint { id: string; x: number; y: number } // id is also the label: "A", "O"
export interface MathFigure {
  xLabel: string; // "" for no axes (plain geometry)
  yLabel: string;
  points: FigPoint[];
  segments: { a: string; b: string; label: string }[]; // between two point ids; label e.g. "$5$ cm"
  circles: { o: string; r: number; label: string }[]; // centre point id
  angles: { a: string; o: string; b: string; label: string }[]; // angle a-o-b at vertex o; label "$90^\\circ$" draws a right angle
}
// A graph: one line per function, with the important points marked.
export interface GraphData {
  title: string;
  xLabel: string;
  yLabel: string;
  lines: { label: string; points: { x: number; y: number }[] }[];
  marks: { x: number; y: number; label: string }[];
}
export interface MathDiagram { kind: "graph" | "figure"; caption: string; graph: GraphData; figure: MathFigure }

const str = { type: "string" } as const;
const num = { type: "number" } as const;
const arr = (props: Record<string, unknown>) => ({ type: "array", items: { type: "object", properties: props, required: Object.keys(props), additionalProperties: false } }) as const;

// Small on purpose: structured output rejects big schemas.
export const MATH_DIAGRAM_SCHEMA = {
  type: "object",
  properties: {
    needed: { type: "boolean" },
    kind: { type: "string", enum: ["graph", "figure"] },
    caption: str,
    xLabel: str,
    yLabel: str,
    curves: arr({ label: str, points: arr({ x: num, y: num }) }),
    marks: arr({ x: num, y: num, label: str }),
    points: arr({ id: str, x: num, y: num }),
    segments: arr({ a: str, b: str, label: str }),
    circles: arr({ o: str, r: num, label: str }),
    angles: arr({ a: str, o: str, b: str, label: str }),
  },
  required: ["needed", "kind", "caption", "xLabel", "yLabel", "curves", "marks", "points", "segments", "circles", "angles"],
  additionalProperties: false,
} as const;

type Rec = Record<string, unknown>;
const s = (x: unknown) => (typeof x === "string" ? x.trim() : "");
const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : NaN);
const recs = (x: unknown) => (Array.isArray(x) ? x : []).map((r) => (r && typeof r === "object" ? r : {}) as Rec);

// Whatever came back (or was saved) as a drawable picture, or null when none is needed
// or there is nothing to draw.
export function cleanDiagram(x: unknown): MathDiagram | null {
  const o = (x && typeof x === "object" ? x : {}) as Rec;
  if (o.needed === false) return null;
  const pt = (p: Rec) => ({ x: n(p.x), y: n(p.y) });
  const ok = (p: { x: number; y: number }) => !Number.isNaN(p.x) && !Number.isNaN(p.y);
  const lines = recs(o.curves).map((c) => ({ label: s(c.label), points: recs(c.points).map(pt).filter(ok) })).filter((c) => c.points.length > 1);
  const marks = recs(o.marks).map((m) => ({ ...pt(m), label: s(m.label) })).filter(ok);
  const points = recs(o.points).map((p) => ({ id: s(p.id), ...pt(p) })).filter((p) => p.id && ok(p));
  const ids = new Set(points.map((p) => p.id));
  const segments = recs(o.segments).map((t) => ({ a: s(t.a), b: s(t.b), label: s(t.label) })).filter((t) => ids.has(t.a) && ids.has(t.b) && t.a !== t.b);
  const circles = recs(o.circles).map((c) => ({ o: s(c.o), r: n(c.r), label: s(c.label) })).filter((c) => ids.has(c.o) && c.r > 0);
  const angles = recs(o.angles).map((t) => ({ a: s(t.a), o: s(t.o), b: s(t.b), label: s(t.label) })).filter((t) => ids.has(t.a) && ids.has(t.o) && ids.has(t.b));
  const kind = o.kind === "graph" || (o.kind !== "figure" && lines.length) ? "graph" : "figure";
  if (kind === "graph" ? !lines.length : !points.length) return null;
  return {
    kind,
    caption: s(o.caption),
    graph: { title: "", xLabel: s(o.xLabel), yLabel: s(o.yLabel), lines, marks },
    figure: { xLabel: s(o.xLabel), yLabel: s(o.yLabel), points, segments, circles, angles },
  };
}
