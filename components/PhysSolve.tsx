"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { findTex, hasGraph, hasScheme, physToMd, qtyTex, type PhysGraph, type PhysScheme, type PhysSlot, type PhysSolution, type PhysWorked, type QtyRole } from "@/lib/physSolve";
import { splitExercise } from "@/lib/solveMap";
import Prose, { Maths } from "./Prose";
import TutorChat from "./TutorChat";
import CheckYourself from "./CheckYourself";

const SIDE_KEY = "opti.physsolve.side";
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
type Section = "example" | "formulas" | "quantities" | "solution";
const SECTIONS: { key: Section; name: string }[] = [
  { key: "example", name: "Simple example" },
  { key: "formulas", name: "Formulas" },
  { key: "quantities", name: "Find the quantities" },
  { key: "solution", name: "Solution" },
];
const ROLE_NAME: Record<QtyRole, string> = { given: "Given", hidden: "Said in words", constant: "From the tables", find: "To find" };
const COLORS = ["var(--accent)", "var(--ok)", "var(--warn)", "var(--accent-3)"];
const WORDS = {
  lt: { given: "Duota", solution: "Sprendimas", answer: "Atsakymas" },
  en: { given: "Given", solution: "Solution", answer: "Answer" },
};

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
// The frame takes the drawing's shape (wide for a throw, tall for a fall), so the
// drawing fills it.
function Scheme({ d }: { d: PhysScheme }) {
  const W = 440;
  const axes = !!(d.xLabel || d.yLabel);
  const pts: [number, number][] = [
    ...d.bodies.map((b) => [b.x, b.y] as [number, number]),
    ...d.spans.flatMap((t) => [[t.x1, t.y1], [t.x2, t.y2]] as [number, number][]),
    ...d.lines.flatMap((t) => [[t.x1, t.y1], [t.x2, t.y2]] as [number, number][]),
  ];
  if (axes) pts.push([0, 0]);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  // A motion along one line has no height (or width): give it some, so it is drawn in the middle.
  const big = Math.max(x1 - x0, y1 - y0) || 1;
  if (x1 - x0 < big * 0.25) { const c = (x0 + x1) / 2; x0 = c - big * 0.3; x1 = c + big * 0.3; }
  if (y1 - y0 < big * 0.2) { const c = (y0 + y1) / 2; y0 = c - big * 0.15; y1 = c + big * 0.15; }
  // Room around the bodies for the arrows and the labels.
  const arrow = Math.max(0, ...d.vectors.map((v) => 34 * v.size));
  const pad = Math.max(44, arrow + 22);
  const H = Math.round(clamp((W - 2 * pad) * ((y1 - y0) / (x1 - x0)) + 2 * pad, 190, 440));
  const k = Math.min((W - 2 * pad) / (x1 - x0), (H - 2 * pad) / (y1 - y0));
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const P = (x: number, y: number) => [W / 2 + (x - cx) * k, H / 2 - (y - cy) * k] as const;
  const [ox, oy] = P(0, 0);
  const byId = new Map(d.bodies.map((b) => [b.id, b]));
  const pl = new Placer(W, H);

  // Everything drawn first, so the labels can keep off it.
  const lines = d.lines.map((t) => [P(t.x1, t.y1), P(t.x2, t.y2)] as const);
  const spans = d.spans.map((t) => [P(t.x1, t.y1), P(t.x2, t.y2)] as const);
  const vecs = d.vectors.map((v) => {
    const b = byId.get(v.body)!;
    const [x, y] = P(b.x, b.y);
    const r = (v.angle * Math.PI) / 180, len = 34 * v.size;
    return { from: [x + Math.cos(r) * 9, y - Math.sin(r) * 9] as const, to: [x + Math.cos(r) * len, y - Math.sin(r) * len] as const, dir: [Math.cos(r), -Math.sin(r)] as const };
  });
  const dots = d.bodies.map((b) => P(b.x, b.y));
  const xAx = d.xLabel ? [12, W - 10] : null, yAx = d.yLabel ? [H - 12, 10] : null;
  if (xAx) pl.seg(xAx[0], oy, xAx[1], oy);
  if (yAx) pl.seg(ox, yAx[0], ox, yAx[1]);
  lines.forEach(([a, b]) => pl.seg(a[0], a[1], b[0], b[1]));
  spans.forEach(([a, b]) => pl.seg(a[0], a[1], b[0], b[1]));
  vecs.forEach((v) => pl.seg(v.from[0], v.from[1], v.to[0], v.to[1]));
  dots.forEach(([x, y]) => pl.dot(x, y, 9));

  // Axis names at the arrow ends, then the bodies, arrows, distances and lines.
  if (xAx) pl.place("ax", d.xLabel, "axis", [[W - 12, oy - 6, 1, 1], [W - 12, oy + 6, 1, 0]]);
  if (yAx) pl.place("ay", d.yLabel, "axis", [[ox + 9, 8, 0, 0], [ox - 9, 8, 1, 0]]);
  if (axes) pl.place("o", "O", "axis", [[ox - 5, oy + 4, 1, 0], [ox + 5, oy + 4, 0, 0], [ox - 5, oy - 4, 1, 1]]);
  d.bodies.forEach((b, i) => pl.place("b" + i, b.label, "body", around(dots[i][0], dots[i][1], 12)));
  d.vectors.forEach((v, i) => {
    const { from, to, dir } = vecs[i];
    // Past the arrow head first (where a textbook writes it), then beside the arrow.
    const tip: [number, number, number, number] = [to[0] + dir[0] * 5, to[1] + dir[1] * 5, dir[0] > 0.4 ? 0 : dir[0] < -0.4 ? 1 : 0.5, dir[1] > 0.4 ? 0 : dir[1] < -0.4 ? 1 : 0.5];
    pl.place("v" + i, v.label, "vec", [tip, ...beside(from, to, 7, [0.7, 0.45])]);
  });
  d.spans.forEach((t, i) => pl.place("s" + i, t.label, "span", beside(spans[i][0], spans[i][1], 6)));
  d.lines.forEach((t, i) => pl.place("l" + i, t.label, "line", beside(lines[i][0], lines[i][1], 7)));

  return (
    <div className="psdraw" style={{ aspectRatio: `${W}/${H}`, maxWidth: `calc(460px * ${W / H})`, ["--u" as string]: `calc(100cqw / ${W})` }}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Sketch of the situation">
        <defs>
          <marker id="psArrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--accent)" /></marker>
          <marker id="psAxis" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--muted)" /></marker>
          <marker id="psDim" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--fg)" /></marker>
        </defs>
        {xAx && <line x1={xAx[0]} y1={oy} x2={xAx[1]} y2={oy} className="psaxis" markerEnd="url(#psAxis)" />}
        {yAx && <line x1={ox} y1={yAx[0]} x2={ox} y2={yAx[1]} className="psaxis" markerEnd="url(#psAxis)" />}
        {lines.map(([a, b], i) => <line key={"l" + i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} className="psground" />)}
        {spans.map(([a, b], i) => <line key={"s" + i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} className="psspan" markerStart="url(#psDim)" markerEnd="url(#psDim)" />)}
        {vecs.map((v, i) => <line key={"v" + i} x1={v.from[0]} y1={v.from[1]} x2={v.to[0]} y2={v.to[1]} className="psvec" markerEnd="url(#psArrow)" />)}
        {dots.map(([x, y], i) => <circle key={"b" + i} cx={x} cy={y} r={7} className="psdot" />)}
      </svg>
      <Tags p={pl} W={W} H={H} />
    </div>
  );
}

// Round tick steps: 1, 2 or 5 times a power of ten.
function niceStep(range: number) {
  const raw = range / 5 || 1;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  return [1, 2, 5, 10].map((m) => m * p).find((x) => x >= raw)!;
}
const fmt = (v: number) => v.toLocaleString("lt-LT", { maximumFractionDigits: 3 });

// The motion's graph (x(t), v(t) …): one line per body or stage, with the important
// points marked.
export function Graph({ g }: { g: PhysGraph }) {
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

// A worked solution in the notebook's shape: Duota and "– ?" on the left, Sprendimas
// on the right. shown: how many steps are open (the rest wait for "Next step").
function Sheet({ w, lt, shown }: { w: PhysWorked; lt: boolean; shown?: number }) {
  const t = WORDS[lt ? "lt" : "en"];
  const n = shown ?? w.steps.length;
  // A part's letter goes over its first step.
  const partOf = (i: number) => w.steps.slice(0, i + 1).reverse().find((s) => s.part)?.part || "";
  return (
    <div className="pssheet">
      <div className="psgiven">
        <p className="pslab">{t.given}</p>
        {w.given.map((q, i) => <div key={i} className="psq"><Maths text={`$${qtyTex(q)}$`} /></div>)}
        {w.find.length > 0 && <div className="psfind"><Maths text={findTex(w.find)} /></div>}
      </div>
      <div className="pswork">
        <p className="pslab">{t.solution}</p>
        {w.axis && <div className="psaxisnote"><Prose text={w.axis} /></div>}
        {w.steps.slice(0, n).map((s, i) => {
          const head = s.part && s.part !== partOf(i - 1);
          return (
            <div key={i} className="psstep">
              {head && <span className="badge">{s.part}</span>}
              {s.text && <Prose text={s.text} />}
              {s.tex && <Prose text={`$$${s.tex}$$`} />}
            </div>
          );
        })}
        {n >= w.steps.length && w.answer && <div className="psans"><b>{t.answer}:</b> <Maths text={w.answer} /></div>}
      </div>
    </div>
  );
}

// "Next" and "Show all" for something revealed one piece at a time.
function Reveal({ n, total, next, all, onN }: { n: number; total: number; next: string; all: string; onN: (n: number) => void }) {
  if (n >= total) return null;
  return (
    <div className="actions">
      <button className="btn sm" type="button" onClick={() => onN(n + 1)}>{next}</button>
      <button className="linkbtn" type="button" onClick={() => onN(total)}>{all}</button>
    </div>
  );
}

// One exercise's physics solution: the four sections on the left, the diagram on the right.
// check: "Check yourself", shown once the whole solution is open.
function SolView({ p, lt, active, sideW, onSideW, check }: { p: PhysSolution; lt: boolean; active: boolean; sideW: number; onSideW: (w: number) => void; check: React.ReactNode }) {
  const [sec, setSec] = useState<Section>("example");
  const [qn, setQn] = useState(0); // quantities shown
  const [sn, setSn] = useState(0); // solution steps shown
  const boxRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLDivElement>(null);
  const at = SECTIONS.findIndex((x) => x.key === sec);
  const go = (s: Section) => { setSec(s); mainRef.current?.scrollTo({ top: 0 }); };
  const sch = hasScheme(p.diagram.scheme), gr = hasGraph(p.diagram.graph);

  function resizeDown(e: React.PointerEvent<HTMLDivElement>) {
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const sx = e.clientX, sw = sideW;
    const max = (boxRef.current?.clientWidth || 1200) - 320;
    const mv = (ev: PointerEvent) => onSideW(clamp(sw - (ev.clientX - sx), 260, max));
    const end = () => { el.removeEventListener("pointermove", mv); el.removeEventListener("pointerup", end); el.removeEventListener("pointercancel", end); };
    el.addEventListener("pointermove", mv);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  }

  function body() {
    if (sec === "example") {
      return (
        <>
          <p className="note">The same kind of exercise with easy numbers, written the way your notebook does it.</p>
          {p.example.text && <div className="smhint smeasy"><b>Really simple example</b><Prose text={p.example.text} /></div>}
          <Sheet w={p.example} lt={lt} />
        </>
      );
    }
    if (sec === "formulas") {
      return (
        <>
          <p className="note">The formulas this exercise needs. Every letter is explained, with its SI unit.</p>
          {p.formulas.map((f, i) => (
            <div key={i} className="psformula">
              <div className="pshead"><b><Maths text={f.name} /></b></div>
              <Prose text={`$$${f.tex}$$`} />
              {f.meaning && <Prose text={f.meaning} />}
              {f.symbols.length > 0 && (
                <dl className="pssyms">
                  {f.symbols.map((y, j) => <div key={j}><dt><Maths text={`$${y.sym}$`} /></dt><dd><Maths text={y.name} />{y.unit && <span className="unit">{y.unit}</span>}</dd></div>)}
                </dl>
              )}
              {f.example && <div className="smex"><Maths text={f.example} /></div>}
            </div>
          ))}
        </>
      );
    }
    if (sec === "quantities") {
      const items = p.quantities.items;
      return (
        <>
          {p.quantities.tips.length > 0 && (
            <div className="smhint">
              <b>How to find the physical quantities</b>
              <ul className="pstips">{p.quantities.tips.map((x, i) => <li key={i}><Prose text={x} /></li>)}</ul>
            </div>
          )}
          <p className="note">Read the exercise above and find them yourself first. Then check one by one.</p>
          <ol className="psfound">
            {items.slice(0, qn).map((q, i) => (
              <li key={i} className={"r-" + q.role}>
                <div className="psphrase"><span className="role">{ROLE_NAME[q.role]}</span><q><Maths text={q.phrase} /></q></div>
                <div className="psis"><span aria-hidden="true">→</span> <Maths text={q.name} /> <Maths text={`$${[q.sym, q.value, q.si].filter(Boolean).join(" = ")}${q.role === "find" ? "$ – ?" : "$"}`} /></div>
                {q.how && <p className="note"><Maths text={q.how} /></p>}
              </li>
            ))}
          </ol>
          <Reveal n={qn} total={items.length} next={qn ? "Next quantity" : "Show the first quantity"} all="Show all" onN={setQn} />
          {qn >= items.length && (
            <div className="smhint">
              <b>So you write</b>
              <Sheet w={{ ...p.solution, axis: "", steps: [], answer: "" }} lt={lt} />
            </div>
          )}
        </>
      );
    }
    return (
      <>
        <p className="note">Try it in your notebook first. Then open the solution one step at a time.</p>
        <Sheet w={p.solution} lt={lt} shown={sn} />
        <Reveal n={sn} total={p.solution.steps.length} next={sn ? "Next step" : "Show the first step"} all="Show the whole solution" onN={setSn} />
        {sn >= p.solution.steps.length && check}
      </>
    );
  }

  return (
    <div className="psbox" hidden={!active} ref={boxRef} style={{ gridTemplateColumns: `minmax(0,1fr) 12px ${sideW}px` }}>
      <div className="psmain">
        <div className="pssecs" role="tablist" aria-label="Sections">
          {SECTIONS.map((x, i) => (
            <button key={x.key} type="button" role="tab" aria-selected={x.key === sec} className={"pssec" + (x.key === sec ? " on" : "")} onClick={() => go(x.key)}>
              <span className="num">{i + 1}</span>{x.name}
            </button>
          ))}
        </div>
        <div className="psbody" ref={mainRef} role="tabpanel">
          {body()}
          {at < SECTIONS.length - 1 && (
            <div className="psnext"><button className="btn ghost sm" type="button" onClick={() => go(SECTIONS[at + 1].key)}>Next: {SECTIONS[at + 1].name} →</button></div>
          )}
        </div>
      </div>
      <div
        className="smresize"
        role="separator"
        aria-orientation="vertical"
        aria-label="Panel width"
        aria-valuenow={sideW}
        aria-valuemin={260}
        tabIndex={0}
        onPointerDown={resizeDown}
        onKeyDown={(e) => {
          const max = (boxRef.current?.clientWidth || 1200) - 320;
          if (e.key === "ArrowLeft") onSideW(clamp(sideW + 24, 260, max));
          if (e.key === "ArrowRight") onSideW(clamp(sideW - 24, 260, max));
        }}
      />
      <aside className="smside psside" aria-label="Diagram">
        <p className="eyebrow">Diagram</p>
        {p.diagram.caption && <Prose text={p.diagram.caption} />}
        {sch && <Scheme d={p.diagram.scheme} />}
        {gr && (
          <>
            <p className="psgtitle"><Maths text={p.diagram.graph.title || "Graph"} /></p>
            <Graph g={p.diagram.graph} />
          </>
        )}
        {!sch && !gr && <p className="note">No diagram this time.</p>}
      </aside>
    </div>
  );
}

// The exercise as its condition and its parts: from the solution once it is ready,
// before that from the Notion text.
function exerciseOf(slot: PhysSlot | undefined) {
  const sol = slot?.sol || null;
  return sol && sol.parts.some((p) => p.text)
    ? { condition: sol.exercise, parts: sol.parts.map((p) => ({ label: p.label, text: p.text })) }
    : splitExercise(sol?.exercise || slot?.exercise || "");
}
const condText = (ex: ReturnType<typeof exerciseOf>) => [ex.condition, ...ex.parts.map((p) => `${p.label} ${p.text}`)].filter(Boolean).join("\n\n");

// Physics Solve opens here: the exercise on top, then the solution in the textbook's
// format, a section at a time, with its diagram beside it. With several exercises,
// tabs switch between them; each fills in when Claude is done.
export default function PhysSolve(props: {
  title: string;
  task: string;
  slots: PhysSlot[];
  lang: "lt" | "en";
  streaming: boolean;
  status: string;
  err: string;
  tnote: string;
  onPin: (md: string) => void;
  onCopy: () => void;
  copyLbl: string;
  onStop: () => void;
  onClose: () => void;
  timer?: { time: string; running: boolean; onToggle: () => void; onFinish: (done: boolean) => void } | null;
  // The tutor chat: the subject's name and the language Claude answers in.
  tutor: { subject: string; lang: "lt" | "en" };
}) {
  const { slots, streaming, onClose } = props;
  const [at, setAt] = useState(0);
  // The diagram panel keeps the width you gave it, on this device.
  const [sideW, setSideW] = useState(() => {
    try {
      const w = Number(localStorage.getItem(SIDE_KEY));
      return w >= 260 ? w : 420;
    } catch { return 420; }
  });
  const boxRef = useRef<HTMLDivElement>(null);
  const cur = slots[at] || slots[0];
  const sol = cur?.sol || null;
  const ex = exerciseOf(cur);
  const cond = condText(ex);

  useEffect(() => {
    boxRef.current?.querySelector<HTMLElement>(".wsclose")?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const changeSide = useCallback((w: number) => {
    setSideW(w);
    try { localStorage.setItem(SIDE_KEY, String(Math.round(w))); } catch {}
  }, []);

  return (
    <div className="overlay wsover" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sheet ws" role="dialog" aria-modal="true" aria-labelledby="psTitle" ref={boxRef}>
        <div className="wshead">
          <div className="wstitle">
            <h1 id="psTitle">{props.title}</h1>
            {props.task && <p className="note">{props.task}</p>}
          </div>
          {props.timer && (
            <div className={"wsclock" + (props.timer.running ? " run" : "")} role="group" aria-label="Homework timer">
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="13.5" r="7.5" /><path d="M12 9.5v4l2.5 2M10 3h4M12 3v3" /></svg>
              <span className="time" aria-live="off">{props.timer.time}</span>
              <button className={"btn sm" + (props.timer.running ? " ghost" : "")} type="button" onClick={props.timer.onToggle}>{props.timer.running ? "Stop" : "Start"}</button>
              <button className="btn ghost sm" type="button" onClick={() => props.timer!.onFinish(true)}>Finished</button>
              <button className="linkbtn" type="button" onClick={() => props.timer!.onFinish(false)}>Didn&apos;t finish</button>
            </div>
          )}
          <div className="actions">
            {cond && <button className="btn ghost sm" type="button" onClick={() => props.onPin(cond)} title="Pin the exercise to the screen">Pin exercise</button>}
            {streaming ? <button className="btn ghost sm" type="button" onClick={props.onStop}>Stop</button> : sol && <button className="btn ghost sm" type="button" onClick={props.onCopy}>{props.copyLbl}</button>}
            <button type="button" className="x wsclose" aria-label="Close" onClick={onClose}>×</button>
          </div>
        </div>
        {(props.status || props.err || props.tnote) && (
          <div className="wsmsgs">
            {props.status && <div className="status"><span className="spin" aria-hidden="true" /><span>{props.status}</span></div>}
            {props.err && <div className="msg bad" role="alert">{props.err}</div>}
            {props.tnote && <div className="msg warn" role="status">{props.tnote}</div>}
          </div>
        )}
        {slots.length > 1 && (
          <div className="smtabs" role="tablist" aria-label="Exercises">
            {slots.map((x, i) => (
              <button key={i} type="button" role="tab" aria-selected={i === at} className={"smtab" + (i === at ? " on" : "")} onClick={() => setAt(i)}>
                {!x.sol && !x.err && streaming && <span className="spin" aria-hidden="true" />}
                {x.err && <span className="bad" aria-label="failed">!</span>}
                <span className="lab">{x.task}</span>
              </button>
            ))}
          </div>
        )}
        <section className="smcond" aria-label="Exercise">
          {ex.condition && <div className="smcondmain"><p className="eyebrow">Exercise</p><Prose text={ex.condition} /></div>}
          {ex.parts.length > 0 && (
            <div className="smcondparts">
              {ex.parts.map((p, i) => <div key={i} className="smcondpart"><span className="badge">{p.label.replace(/\)$/, "")}</span><Prose text={p.text} /></div>)}
            </div>
          )}
          {!ex.condition && !ex.parts.length && <p className="note">{streaming ? "Reading the exercise from your photo…" : "No exercise text."}</p>}
        </section>
        {slots.map((x, i) => (x.sol ? (
          <SolView
            key={i} p={x.sol} lt={props.lang === "lt"} active={i === at} sideW={sideW} onSideW={changeSide}
            check={<CheckYourself subject={props.tutor.subject} lang={props.tutor.lang} exercise={condText(exerciseOf(x))} solution={physToMd(x.sol, props.lang === "lt")} ready />}
          />
        ) : null))}
        {!sol && (
          <div className="smwait">
            {cur?.err && slots.length > 1 ? <div className="msg bad" role="alert">{cur.err}</div>
              : streaming ? <><span className="spin" aria-hidden="true" /><p className="note">Claude is writing the solution and drawing the diagram…</p></>
              : <p className="note">No solution this time.</p>}
          </div>
        )}
        <TutorChat subject={props.tutor.subject} lang={props.tutor.lang} chatKey={String(at)} exercise={cond} solution={sol ? physToMd(sol, props.lang === "lt") : ""} ready={!!cond} />
      </div>
    </div>
  );
}
