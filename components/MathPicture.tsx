"use client";

import type { MathDiagram, MathFigure } from "@/lib/mathDiagram";
import { Graph, Placer, Tags, around, beside } from "./PhysSolve";
import Prose from "./Prose";

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

// A geometry or trigonometry figure: points, sides, circles and marked angles, on axes
// when it lives on the coordinate plane. Drawn to scale from Claude's coordinates; the
// frame takes the figure's shape.
function Figure({ f }: { f: MathFigure }) {
  const W = 420;
  const axes = !!(f.xLabel || f.yLabel);
  const byId = new Map(f.points.map((p) => [p.id, p]));
  const xs = f.points.map((p) => p.x), ys = f.points.map((p) => p.y);
  for (const c of f.circles) {
    const o = byId.get(c.o)!;
    xs.push(o.x - c.r, o.x + c.r);
    ys.push(o.y - c.r, o.y + c.r);
  }
  if (axes) { xs.push(0); ys.push(0); }
  let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const big = Math.max(x1 - x0, y1 - y0) || 1;
  if (x1 - x0 < big * 0.3) { const c = (x0 + x1) / 2; x0 = c - big * 0.15; x1 = c + big * 0.15; }
  if (y1 - y0 < big * 0.3) { const c = (y0 + y1) / 2; y0 = c - big * 0.15; y1 = c + big * 0.15; }
  const pad = 40;
  const H = Math.round(clamp((W - 2 * pad) * ((y1 - y0) / (x1 - x0)) + 2 * pad, 200, 440));
  const k = Math.min((W - 2 * pad) / (x1 - x0), (H - 2 * pad) / (y1 - y0));
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const P = (x: number, y: number) => [W / 2 + (x - cx) * k, H / 2 - (y - cy) * k] as const;
  const at = (id: string) => { const p = byId.get(id)!; return P(p.x, p.y); };
  const [ox, oy] = P(0, 0);
  // The middle of the figure: point names go on the side away from it.
  const mid = P(f.points.reduce((s, p) => s + p.x, 0) / f.points.length, f.points.reduce((s, p) => s + p.y, 0) / f.points.length);
  const pl = new Placer(W, H);

  const segs = f.segments.map((t) => [at(t.a), at(t.b)] as const);
  const circles = f.circles.map((c) => ({ c: at(c.o), r: c.r * k }));
  const angles = f.angles.map((t) => {
    const o = at(t.o), a = at(t.a), b = at(t.b);
    const ua = Math.atan2(a[1] - o[1], a[0] - o[0]), ub = Math.atan2(b[1] - o[1], b[0] - o[0]);
    let d = ub - ua;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    const right = /90/.test(t.label) || Math.abs(Math.abs(d) - Math.PI / 2) < 0.02;
    const r = 18, m = ua + d / 2;
    const pa = [o[0] + Math.cos(ua) * r, o[1] + Math.sin(ua) * r], pb = [o[0] + Math.cos(ub) * r, o[1] + Math.sin(ub) * r];
    const path = right
      ? `M${o[0] + Math.cos(ua) * 12},${o[1] + Math.sin(ua) * 12} L${o[0] + Math.cos(ua) * 12 + Math.cos(ub) * 12},${o[1] + Math.sin(ua) * 12 + Math.sin(ub) * 12} L${o[0] + Math.cos(ub) * 12},${o[1] + Math.sin(ub) * 12}`
      : `M${pa[0]},${pa[1]} A${r},${r} 0 0 ${d > 0 ? 1 : 0} ${pb[0]},${pb[1]}`;
    return { o, m, path };
  });
  const dots = f.points.map((p) => P(p.x, p.y));
  if (axes) { pl.seg(10, oy, W - 8, oy); pl.seg(ox, H - 10, ox, 8); }
  segs.forEach(([a, b]) => pl.seg(a[0], a[1], b[0], b[1]));
  circles.forEach(({ c, r }) => { for (let i = 0; i < 24; i++) pl.dot(c[0] + Math.cos((i * Math.PI) / 12) * r, c[1] + Math.sin((i * Math.PI) / 12) * r, 1); });
  dots.forEach(([x, y]) => pl.dot(x, y, 6));

  if (f.xLabel) pl.place("ax", f.xLabel, "axis", [[W - 10, oy - 6, 1, 1], [W - 10, oy + 6, 1, 0]]);
  if (f.yLabel) pl.place("ay", f.yLabel, "axis", [[ox + 9, 6, 0, 0], [ox - 9, 6, 1, 0]]);
  // Point names outside the figure first.
  f.points.forEach((p, i) => {
    const [x, y] = dots[i];
    const dx = x - mid[0], dy = y - mid[1], L = Math.hypot(dx, dy) || 1;
    const out: [number, number, number, number] = [x + (dx / L) * 10, y + (dy / L) * 10, dx > 3 ? 0 : dx < -3 ? 1 : 0.5, dy > 3 ? 0 : dy < -3 ? 1 : 0.5];
    pl.place("p" + i, p.id, "body", [out, ...around(x, y, 10)]);
  });
  angles.forEach((t, i) => {
    const r = 32;
    pl.place("g" + i, f.angles[i].label, "vec", [[t.o[0] + Math.cos(t.m) * r, t.o[1] + Math.sin(t.m) * r, 0.5, 0.5], [t.o[0] + Math.cos(t.m) * (r + 12), t.o[1] + Math.sin(t.m) * (r + 12), 0.5, 0.5]]);
  });
  f.segments.forEach((t, i) => pl.place("s" + i, t.label, "span", beside(segs[i][0], segs[i][1], 7)));
  f.circles.forEach((t, i) => pl.place("c" + i, t.label, "line", around(circles[i].c[0], circles[i].c[1] - circles[i].r, 6)));

  return (
    <div className="psdraw" style={{ aspectRatio: `${W}/${H}`, maxWidth: `calc(440px * ${W / H})`, ["--u" as string]: `calc(100cqw / ${W})` }}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Figure">
        <defs><marker id="mfAxis" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--muted)" /></marker></defs>
        {axes && <line x1={10} y1={oy} x2={W - 8} y2={oy} className="psaxis" markerEnd="url(#mfAxis)" />}
        {axes && <line x1={ox} y1={H - 10} x2={ox} y2={8} className="psaxis" markerEnd="url(#mfAxis)" />}
        {circles.map(({ c, r }, i) => <circle key={"c" + i} cx={c[0]} cy={c[1]} r={r} className="mfcircle" />)}
        {segs.map(([a, b], i) => <line key={"s" + i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} className="mfseg" />)}
        {angles.map((t, i) => <path key={"g" + i} d={t.path} className="mfangle" />)}
        {dots.map(([x, y], i) => <circle key={"p" + i} cx={x} cy={y} r={4} className="psdot" />)}
      </svg>
      <Tags p={pl} W={W} H={H} />
    </div>
  );
}

// The General solution's picture: a function's graph or a figure, with its caption.
export default function MathPicture({ d }: { d: MathDiagram }) {
  return (
    <div className="smhint smpic">
      <b>Picture</b>
      {d.kind === "graph" ? <Graph g={d.graph} /> : <Figure f={d.figure} />}
      {d.caption && <Prose text={d.caption} />}
    </div>
  );
}
