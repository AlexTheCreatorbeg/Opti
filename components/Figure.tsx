"use client";

import type { GraphData } from "@/lib/mathDiagram";
import { Maths } from "./Prose";

// Drawing helpers for the pictures in Solve: labels that find a free spot next to what
// they name, and the graph of a function.

const COLORS = ["var(--accent)", "var(--ok)", "var(--warn)", "var(--accent-3)"];

// The short LaTeX of a drawing's labels ("$s_1=1215$ m", "$\vec{g}$") as plain text
// with sub- and superscripts. MathJax mis-sizes maths in small labels pinned over a
// drawing, and these labels only ever need letters, indices and numbers.
const GREEK: Record<string, string> = { alpha: "α", beta: "β", gamma: "γ", Delta: "Δ", delta: "δ", varphi: "φ", phi: "φ", omega: "ω", mu: "μ", rho: "ρ", lambda: "λ", pi: "π", theta: "θ", eta: "η", nu: "ν", tau: "τ", approx: "≈", cdot: "·", times: "×", circ: "°", le: "≤", ge: "≥", infty: "∞", to: "→" };
function flat(tex: string) {
  let t = tex.replace(/\$/g, "").replace(/\{,\}/g, ",");
  for (let i = 0; i < 4; i++) {
    t = t
      .replace(/\\(?:text|mathrm|mathit|operatorname)\{([^{}]*)\}/g, "$1")
      .replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, "$1/$2")
      .replace(/\\(?:vec|overrightarrow)\{([^{}]*)\}/g, "\u0001$1\u0002")
      .replace(/\\vec\s*([A-Za-z])/g, "\u0001$1\u0002");
  }
  return t
    .replace(/\\(?:quad|qquad|,|;|!| )/g, " ")
    .replace(/\\([A-Za-z]+)/g, (m, w) => GREEK[w] ?? m)
    .replace(/\\/g, "");
}
function Flat({ text }: { text: string }) {
  const out: React.ReactNode[] = [];
  // A vector (marked by flat) gets an arrow over it; _ and ^ make sub- and superscripts.
  const re = /\u0001([^\u0002]*)\u0002|([_^])(?:\{([^{}]*)\}|(.))/g;
  const t = flat(text);
  let at = 0;
  for (const m of t.matchAll(re)) {
    out.push(t.slice(at, m.index).replace(/[{}]/g, ""));
    const v = (m[1] ?? m[3] ?? m[4]).replace(/[{}]/g, "");
    out.push(m[1] != null ? <span key={m.index} className="vec">{v}</span> : m[2] === "_" ? <sub key={m.index}>{v}</sub> : <sup key={m.index}>{v}</sup>);
    at = m.index! + m[0].length;
  }
  out.push(t.slice(at).replace(/[{}]/g, ""));
  return <>{out}</>;
}

// Labels over a drawing. They are HTML (see Flat) laid over the SVG, sized in the
// drawing's own units (--u is one unit of the viewBox), so the labels and the drawing
// always grow and shrink together and a label stays next to what it names.
const FS = 13; // label font size, in drawing units
type Box = { x: number; y: number; w: number; h: number };
type Placed = Box & { key: string; text: string; cls: string };

// About how much room a label takes: letters ~0.52 of the font size, indices smaller.
function labelBox(text: string): { w: number; h: number } {
  const t = flat(text).replace(/[\u0001\u0002{}]/g, "");
  let n = 0;
  for (const m of t.matchAll(/([_^])(?:\{([^{}]*)\}|(.))|(.)/g)) n += m[4] != null ? 1 : (m[2] ?? m[3] ?? "").length * 0.72;
  return { w: n * FS * 0.52 + 6, h: FS * (/[_^]/.test(t) || /\\vec|overrightarrow/.test(text) ? 1.55 : 1.3) };
}

// Puts each label at the first of its candidate spots that is free: not over another
// label, not over a line, arrow or body of the drawing, and inside the frame.
export class Placer {
  out: Placed[] = [];
  private pts: [number, number][] = [];
  constructor(private W: number, private H: number) {}
  seg(x1: number, y1: number, x2: number, y2: number) {
    const n = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 4));
    for (let i = 0; i <= n; i++) this.pts.push([x1 + ((x2 - x1) * i) / n, y1 + ((y2 - y1) * i) / n]);
  }
  dot(x: number, y: number, r: number) {
    for (let a = 0; a < 8; a++) this.pts.push([x + Math.cos((a * Math.PI) / 4) * r, y + Math.sin((a * Math.PI) / 4) * r]);
    this.pts.push([x, y]);
  }
  private score(b: Box) {
    const { W, H } = this;
    let s = (Math.max(0, 2 - b.x) + Math.max(0, b.x + b.w - W + 2) + Math.max(0, 2 - b.y) + Math.max(0, b.y + b.h - H + 2)) * 60;
    for (const o of this.out) {
      const ox = Math.min(b.x + b.w, o.x + o.w) - Math.max(b.x, o.x), oy = Math.min(b.y + b.h, o.y + o.h) - Math.max(b.y, o.y);
      if (ox > -2 && oy > -2) s += 400 + (ox + 2) * (oy + 2) * 6;
    }
    for (const [x, y] of this.pts) if (x > b.x - 1 && x < b.x + b.w + 1 && y > b.y - 1 && y < b.y + b.h + 1) s += 40;
    return s;
  }
  // spots: where the label's box would go, as its centre and which side it hangs off.
  // ax/ay: 0 = the box starts at the spot, 0.5 = centred on it, 1 = ends at it.
  place(key: string, text: string, cls: string, spots: [number, number, number, number][]) {
    if (!text.trim()) return;
    const { w, h } = labelBox(text);
    let best: Box | null = null, bs = Infinity;
    spots.forEach(([x, y, ax, ay], i) => {
      const b = { x: x - w * ax, y: y - h * ay, w, h };
      const s = this.score(b) + i * 6;
      if (s < bs) { bs = s; best = b; }
    });
    this.out.push({ ...best!, key, text, cls });
  }
}

export function Tags({ p, W, H }: { p: Placer; W: number; H: number }) {
  return (
    <div className="pstags" aria-hidden="true">
      {p.out.map((t) => (
        <div key={t.key} className={"pstag " + t.cls} style={{ left: (t.x / W) * 100 + "%", top: (t.y / H) * 100 + "%", width: (t.w / W) * 100 + "%", height: (t.h / H) * 100 + "%" }}>
          <span><Flat text={t.text} /></span>
        </div>
      ))}
    </div>
  );
}

// Spots around a point, nearest side first: above, below, right, left, then the corners.
export const around = (x: number, y: number, r: number): [number, number, number, number][] => [
  [x, y - r, 0.5, 1], [x, y + r, 0.5, 0], [x + r, y, 0, 0.5], [x - r, y, 1, 0.5],
  [x + r * 0.7, y - r * 0.7, 0, 1], [x - r * 0.7, y - r * 0.7, 1, 1], [x + r * 0.7, y + r * 0.7, 0, 0], [x - r * 0.7, y + r * 0.7, 1, 0],
  [x, y - r * 2.4, 0.5, 1], [x, y + r * 2.4, 0.5, 0],
];

// Spots beside a line from a to b: either side of it at a few points along it.
export function beside(a: readonly [number, number], b: readonly [number, number], gap: number, along = [0.5, 0.35, 0.65, 0.2, 0.8]): [number, number, number, number][] {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
  const nx = -dy / L, ny = dx / L; // one normal; the other is its negative
  const out: [number, number, number, number][] = [];
  for (const f of along) {
    for (const sgn of [1, -1]) {
      const x = a[0] + dx * f + nx * gap * sgn, y = a[1] + dy * f + ny * gap * sgn;
      // Hang the box away from the line on the side it is on.
      const ax = Math.abs(nx * sgn) < 0.3 ? 0.5 : nx * sgn > 0 ? 0 : 1, ay = Math.abs(ny * sgn) < 0.3 ? 0.5 : ny * sgn > 0 ? 0 : 1;
      out.push([x, y, ax, ay]);
    }
  }
  return out;
}

// The situation, like the textbook's picture: the axes, the ground or slope, each body
// with its arrows (velocity, acceleration, forces) and the distances between things.

// Round tick steps: 1, 2 or 5 times a power of ten.
function niceStep(range: number) {
  const raw = range / 5 || 1;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  return [1, 2, 5, 10].map((m) => m * p).find((x) => x >= raw)!;
}
const fmt = (v: number) => v.toLocaleString("lt-LT", { maximumFractionDigits: 3 });

// The motion's graph (x(t), v(t) …): one line per body or stage, with the important
// points marked.
export function Graph({ g }: { g: GraphData }) {
  const W = 440, H = 290, L = 46, R = 26, T = 30, B = 34;
  const pts = [...g.lines.flatMap((l) => l.points), ...g.marks];
  const x0 = Math.min(0, ...pts.map((p) => p.x)), x1 = Math.max(...pts.map((p) => p.x));
  const y0 = Math.min(0, ...pts.map((p) => p.y)), y1 = Math.max(0, ...pts.map((p) => p.y));
  const sx = niceStep(x1 - x0), sy = niceStep(y1 - y0);
  const X0 = Math.floor(x0 / sx) * sx, X1 = Math.ceil(x1 / sx) * sx || sx;
  const Y0 = Math.floor(y0 / sy) * sy, Y1 = Math.ceil(y1 / sy) * sy || sy;
  const px = (x: number) => L + ((x - X0) / (X1 - X0)) * (W - L - R);
  const py = (y: number) => H - B - ((y - Y0) / (Y1 - Y0)) * (H - T - B);
  const ticks = (a: number, b: number, st: number) => Array.from({ length: Math.round((b - a) / st) + 1 }, (_, i) => +(a + i * st).toPrecision(10));
  const legend = g.lines.length > 1 || g.lines.some((l) => l.label);
  const xo = px(Math.max(0, X0)), yo = py(0);

  const pl = new Placer(W, H);
  pl.seg(L, yo, W - 6, yo);
  pl.seg(xo, H - B + 4, xo, 6);
  g.lines.forEach((l) => l.points.forEach((p, i) => i && pl.seg(px(l.points[i - 1].x), py(l.points[i - 1].y), px(p.x), py(p.y))));
  g.marks.forEach((m) => {
    pl.seg(px(m.x), py(m.y), px(m.x), yo);
    pl.seg(px(m.x), py(m.y), xo, py(m.y));
    pl.dot(px(m.x), py(m.y), 5);
  });
  // The tick numbers are taken too.
  ticks(X0, X1, sx).forEach((t) => pl.dot(px(t), H - B + 12, 4));
  ticks(Y0, Y1, sy).forEach((t) => pl.seg(L - 26, py(t), L - 8, py(t)));
  if (g.xLabel) pl.place("ax", g.xLabel, "axis", [[W - 6, yo - 6, 1, 1], [W - 6, yo + 6, 1, 0]]);
  if (g.yLabel) pl.place("ay", g.yLabel, "axis", [[xo + 9, 4, 0, 0], [xo - 9, 4, 1, 0]]);
  g.marks.forEach((m, i) => pl.place("m" + i, m.label, "mark", around(px(m.x), py(m.y), 9)));

  return (
    <>
      <div className="psdraw" style={{ aspectRatio: `${W}/${H}`, maxWidth: `calc(400px * ${W / H})`, ["--u" as string]: `calc(100cqw / ${W})` }}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={"Graph" + (g.title ? ": " + g.title : "")}>
          <defs><marker id="psAxis2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--muted)" /></marker></defs>
          {ticks(X0, X1, sx).map((t) => <g key={"x" + t}><line x1={px(t)} y1={T} x2={px(t)} y2={H - B} className="psgrid" /><text x={px(t)} y={H - B + 15} className="pstick" textAnchor="middle">{fmt(t)}</text></g>)}
          {ticks(Y0, Y1, sy).map((t) => <g key={"y" + t}><line x1={L} y1={py(t)} x2={W - R} y2={py(t)} className="psgrid" /><text x={L - 6} y={py(t) + 4} className="pstick" textAnchor="end">{fmt(t)}</text></g>)}
          <line x1={L} y1={yo} x2={W - 6} y2={yo} className="psaxis" markerEnd="url(#psAxis2)" />
          <line x1={xo} y1={H - B + 4} x2={xo} y2={6} className="psaxis" markerEnd="url(#psAxis2)" />
          {g.lines.map((l, i) => <polyline key={i} points={l.points.map((p) => `${px(p.x)},${py(p.y)}`).join(" ")} className="psline" style={{ stroke: COLORS[i % COLORS.length] }} />)}
          {g.marks.map((m, i) => (
            <g key={i}>
              <line x1={px(m.x)} y1={py(m.y)} x2={px(m.x)} y2={yo} className="psguide" />
              <line x1={px(m.x)} y1={py(m.y)} x2={xo} y2={py(m.y)} className="psguide" />
              <circle cx={px(m.x)} cy={py(m.y)} r={4.5} className="psmark" />
            </g>
          ))}
        </svg>
        <Tags p={pl} W={W} H={H} />
      </div>
      {legend && (
        <ul className="pslegend">
          {g.lines.map((l, i) => <li key={i}><i style={{ background: COLORS[i % COLORS.length] }} /><Maths text={l.label || `${i + 1}`} /></li>)}
        </ul>
      )}
    </>
  );
}
