"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { findTex, hasGraph, hasScheme, physToMd, qtyTex, type PhysGraph, type PhysScheme, type PhysSlot, type PhysSolution, type PhysWorked, type QtyRole } from "@/lib/physSolve";
import { splitExercise } from "@/lib/solveMap";
import Prose, { Maths } from "./Prose";
import TutorChat from "./TutorChat";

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

// A label over a drawing, placed in the drawing's own units.
function Tag({ x, y, w, h, text, cls = "", style }: { x: number; y: number; w: number; h: number; text: string; cls?: string; style?: React.CSSProperties }) {
  return <div className={"pstag " + cls} style={{ left: (x / w) * 100 + "%", top: (y / h) * 100 + "%", ...style }}><Flat text={text} /></div>;
}

// The situation, like the textbook's picture: the axes, the ground or slope, each body
// with its arrows (velocity, acceleration, forces) and the distances between things.
function Scheme({ d }: { d: PhysScheme }) {
  const W = 420, H = 280;
  // Room around the bodies for the longest arrow and its label.
  const pad = Math.max(46, ...d.vectors.map((v) => 38 * v.size + 24));
  const pts: [number, number][] = [
    ...d.bodies.map((b) => [b.x, b.y] as [number, number]),
    ...d.spans.flatMap((t) => [[t.x1, t.y1], [t.x2, t.y2]] as [number, number][]),
    ...d.lines.flatMap((t) => [[t.x1, t.y1], [t.x2, t.y2]] as [number, number][]),
  ];
  if (d.xLabel || d.yLabel) pts.push([0, 0]);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  // A motion along one line has no height (or width): give it some, so it is drawn in the middle.
  const big = Math.max(x1 - x0, y1 - y0) || 1;
  if (x1 - x0 < big * 0.25) { const c = (x0 + x1) / 2; x0 = c - big * 0.3; x1 = c + big * 0.3; }
  if (y1 - y0 < big * 0.2) { const c = (y0 + y1) / 2; y0 = c - big * 0.15; y1 = c + big * 0.15; }
  const k = Math.min((W - 2 * pad) / (x1 - x0), (H - 2 * pad) / (y1 - y0));
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const P = (x: number, y: number) => [W / 2 + (x - cx) * k, H / 2 - (y - cy) * k] as const;
  const [ox, oy] = P(0, 0);
  const byId = new Map(d.bodies.map((b) => [b.id, b]));
  const tags: React.ReactNode[] = [];

  return (
    <div className="psdraw" style={{ aspectRatio: `${W}/${H}` }}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Sketch of the situation">
        <defs>
          <marker id="psArrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--accent)" /></marker>
          <marker id="psAxis" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--muted)" /></marker>
          <marker id="psDim" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--fg)" /></marker>
        </defs>
        {d.xLabel && <line x1={10} y1={oy} x2={W - 10} y2={oy} className="psaxis" markerEnd="url(#psAxis)" />}
        {d.yLabel && <line x1={ox} y1={H - 10} x2={ox} y2={10} className="psaxis" markerEnd="url(#psAxis)" />}
        {(d.xLabel || d.yLabel) && <text x={ox - 6} y={oy + 15} className="pstick" textAnchor="end">O</text>}
        {d.lines.map((t, i) => {
          const [a, b] = [P(t.x1, t.y1), P(t.x2, t.y2)];
          if (t.label) tags.push(<Tag key={"l" + i} x={(a[0] + b[0]) / 2} y={(a[1] + b[1]) / 2 + 12} w={W} h={H} text={t.label} cls="below" />);
          return <line key={"l" + i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} className="psground" />;
        })}
        {d.spans.map((t, i) => {
          const [a, b] = [P(t.x1, t.y1), P(t.x2, t.y2)];
          if (t.label) tags.push(<Tag key={"s" + i} x={(a[0] + b[0]) / 2} y={(a[1] + b[1]) / 2} w={W} h={H} text={t.label} cls="span" />);
          return <line key={"s" + i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} className="psspan" markerStart="url(#psDim)" markerEnd="url(#psDim)" />;
        })}
        {d.vectors.map((v, i) => {
          const b = byId.get(v.body)!;
          const [x, y] = P(b.x, b.y);
          const r = (v.angle * Math.PI) / 180, len = 38 * v.size;
          const tx = x + Math.cos(r) * len, ty = y - Math.sin(r) * len;
          // The label sits beside the middle of the arrow, never on its head: under a
          // sideways arrow (the body's own label is above), right of an upright one.
          const side = Math.abs(Math.cos(r)) > 0.7 ? [0, 13] : [13, 0];
          if (v.label) tags.push(<Tag key={"v" + i} x={x + Math.cos(r) * len * 0.6 + side[0]} y={y - Math.sin(r) * len * 0.6 + side[1]} w={W} h={H} text={v.label} cls="vec" />);
          return <line key={"v" + i} x1={x + Math.cos(r) * 9} y1={y - Math.sin(r) * 9} x2={tx} y2={ty} className="psvec" markerEnd="url(#psArrow)" />;
        })}
        {d.bodies.map((b) => {
          const [x, y] = P(b.x, b.y);
          if (b.label) tags.push(<Tag key={"b" + b.id} x={x} y={y - 13} w={W} h={H} text={b.label} cls="body" />);
          return <circle key={b.id} cx={x} cy={y} r={8} className="psdot" />;
        })}
      </svg>
      <div className="pstags" aria-hidden="true">
        {d.xLabel && <Tag x={W - 12} y={oy + 14} w={W} h={H} text={d.xLabel} cls="axis left" />}
        {d.yLabel && <Tag x={ox - 8} y={14} w={W} h={H} text={d.yLabel} cls="axis left" />}
        {tags}
      </div>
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
function Graph({ g }: { g: PhysGraph }) {
  const W = 420, H = 280, L = 48, R = 18, T = 30, B = 34;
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

  return (
    <>
      <div className="psdraw" style={{ aspectRatio: `${W}/${H}` }}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={"Graph" + (g.title ? ": " + g.title : "")}>
          <defs><marker id="psAxis2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--muted)" /></marker></defs>
          {ticks(X0, X1, sx).map((t) => <g key={"x" + t}><line x1={px(t)} y1={T} x2={px(t)} y2={H - B} className="psgrid" /><text x={px(t)} y={H - B + 15} className="pstick" textAnchor="middle">{fmt(t)}</text></g>)}
          {ticks(Y0, Y1, sy).map((t) => <g key={"y" + t}><line x1={L} y1={py(t)} x2={W - R} y2={py(t)} className="psgrid" /><text x={L - 6} y={py(t) + 4} className="pstick" textAnchor="end">{fmt(t)}</text></g>)}
          <line x1={L} y1={py(0)} x2={W - 4} y2={py(0)} className="psaxis" markerEnd="url(#psAxis2)" />
          <line x1={px(Math.max(0, X0))} y1={H - B + 4} x2={px(Math.max(0, X0))} y2={4} className="psaxis" markerEnd="url(#psAxis2)" />
          {g.lines.map((l, i) => <polyline key={i} points={l.points.map((p) => `${px(p.x)},${py(p.y)}`).join(" ")} className="psline" style={{ stroke: COLORS[i % COLORS.length] }} />)}
          {g.marks.map((m, i) => (
            <g key={i}>
              <line x1={px(m.x)} y1={py(m.y)} x2={px(m.x)} y2={py(0)} className="psguide" />
              <line x1={px(m.x)} y1={py(m.y)} x2={px(Math.max(0, X0))} y2={py(m.y)} className="psguide" />
              <circle cx={px(m.x)} cy={py(m.y)} r={4.5} className="psmark" />
            </g>
          ))}
        </svg>
        <div className="pstags" aria-hidden="true">
          {g.xLabel && <Tag x={W - 6} y={py(0) - 14} w={W} h={H} text={g.xLabel} cls="axis left" />}
          {g.yLabel && <Tag x={px(Math.max(0, X0)) + 8} y={8} w={W} h={H} text={g.yLabel} cls="axis right" />}
          {g.marks.map((m, i) => m.label && <Tag key={i} x={px(m.x)} y={py(m.y) - 10} w={W} h={H} text={m.label} cls="mark" style={px(m.x) > W - 90 ? { transform: "translate(-100%,-100%)" } : undefined} />)}
        </div>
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
function SolView({ p, lt, active, sideW, onSideW }: { p: PhysSolution; lt: boolean; active: boolean; sideW: number; onSideW: (w: number) => void }) {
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
              <div className="pshead"><b>{f.name}</b></div>
              <Prose text={`$$${f.tex}$$`} />
              {f.meaning && <Prose text={f.meaning} />}
              {f.symbols.length > 0 && (
                <dl className="pssyms">
                  {f.symbols.map((y, j) => <div key={j}><dt><Maths text={`$${y.sym}$`} /></dt><dd>{y.name}{y.unit && <span className="unit">{y.unit}</span>}</dd></div>)}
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
                <div className="psis"><span aria-hidden="true">→</span> {q.name} <Maths text={`$${[q.sym, q.value, q.si].filter(Boolean).join(" = ")}${q.role === "find" ? "$ – ?" : "$"}`} /></div>
                {q.how && <p className="note">{q.how}</p>}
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
  const ex = sol && sol.parts.some((p) => p.text)
    ? { condition: sol.exercise, parts: sol.parts.map((p) => ({ label: p.label, text: p.text })) }
    : splitExercise(sol?.exercise || cur?.exercise || "");
  const cond = [ex.condition, ...ex.parts.map((p) => `${p.label} ${p.text}`)].filter(Boolean).join("\n\n");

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
        {slots.map((x, i) => (x.sol ? <SolView key={i} p={x.sol} lt={props.lang === "lt"} active={i === at} sideW={sideW} onSideW={changeSide} /> : null))}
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
