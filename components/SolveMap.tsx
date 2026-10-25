"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MapSlot, SolveMap as MapData } from "@/lib/solveMap";
import Prose from "./Prose";

type Kind = "method" | "step" | "case" | "part";
interface Node { key: string; kind: Kind; id: string; label: string; r: number; x: number; y: number; vx: number; vy: number; fixed: boolean }
interface Link { a: string; b: string; len: number }
type Drag =
  | { mode: "node"; key: string; sx: number; sy: number; moved: boolean }
  | { mode: "pan"; sx: number; sy: number; vx: number; vy: number }
  | { mode: "pinch"; d: number; k: number; cx: number; cy: number; vx: number; vy: number };

const RADIUS: Record<Kind, number> = { method: 22, step: 12, case: 15, part: 8 };
const LEN: Record<Kind, number> = { method: 0, step: 110, case: 120, part: 85 };
const KIND_NAME: Record<Kind, string> = { method: "Method", step: "Step", case: "Special case", part: "Part" };
const short = (t: string, n = 26) => (t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

// The graph: the method in the middle, its steps chained off it, each case off the
// step where it branches, and each part off its case (or the last step when it
// follows the main path).
function build(map: MapData) {
  const nodes: Node[] = [];
  const links: Link[] = [];
  const add = (kind: Kind, id: string, label: string, parent: string | null, i: number) => {
    const key = kind === "method" ? "m" : kind[0] + ":" + id;
    const p = parent ? nodes.find((n) => n.key === parent) : null;
    const a = i * 2.39996; // golden angle, so first positions spread out evenly
    const d = p ? LEN[kind] : 0;
    nodes.push({ key, kind, id, label, r: RADIUS[kind], x: (p?.x || 0) + Math.cos(a) * d, y: (p?.y || 0) + Math.sin(a) * d, vx: 0, vy: 0, fixed: false });
    if (parent) links.push({ a: parent, b: key, len: LEN[kind] });
    return key;
  };
  add("method", "", map.method.label, null, 0);
  let prev = "m";
  map.steps.forEach((t, i) => { prev = add("step", t.id, t.label, prev, i + 1); });
  const lastStep = prev;
  map.cases.forEach((c, i) => add("case", c.id, c.label, c.step ? "s:" + c.step : "m", i + 3));
  map.parts.forEach((p, i) => add("part", p.id, p.label, p.case ? "c:" + p.case : lastStep, i + 5));
  return { nodes, links };
}

// One tick of the layout: bubbles push each other away, links pull like springs,
// and a weak pull keeps the whole graph near the middle.
function tick(nodes: Node[], links: Link[], byKey: Map<string, Node>, alpha: number) {
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i], b = nodes[j];
      let dx = a.x - b.x, dy = a.y - b.y;
      if (!dx && !dy) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; }
      const d2 = Math.max(dx * dx + dy * dy, 100);
      const d = Math.sqrt(d2);
      // Labels sit under the dots, so bubbles closer than this shove each other hard.
      const gap = a.r + b.r + 34;
      const f = (8000 * alpha) / d2 + (d < gap ? (gap - d) * 0.5 : 0);
      a.vx += (dx / d) * f; a.vy += (dy / d) * f;
      b.vx -= (dx / d) * f; b.vy -= (dy / d) * f;
    }
  }
  for (const l of links) {
    const a = byKey.get(l.a)!, b = byKey.get(l.b)!;
    const dx = b.x - a.x, dy = b.y - a.y;
    const d = Math.sqrt(dx * dx + dy * dy) || 1;
    const f = ((d - l.len) / d) * alpha * 0.12;
    b.vx -= dx * f; b.vy -= dy * f;
    a.vx += dx * f; a.vy += dy * f;
  }
  for (const n of nodes) {
    n.vx -= n.x * 0.006 * alpha; n.vy -= n.y * 0.006 * alpha;
    n.vx *= 0.6; n.vy *= 0.6;
    if (!n.fixed) { n.x += n.vx; n.y += n.vy; }
  }
}

// One exercise's map: the graph and the side panel. Drag a bubble and the others
// follow, drag the background to move around, scroll or pinch to zoom. Clicking a
// bubble opens it in the side panel.
function MapView({ map, active }: { map: MapData; active: boolean }) {
  const [sel, setSel] = useState("m");
  const [hover, setHover] = useState<string | null>(null);
  const [shown, setShown] = useState<Record<string, number>>({}); // per part: 1 = key numbers shown, 2 = answer too
  const [, setFrame] = useState(0);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const svgRef = useRef<SVGSVGElement>(null);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const fitted = useRef(false);
  const drag = useRef<Drag | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const alpha = useRef(0);
  const raf = useRef(0);

  const graph = useMemo(() => {
    const g = build(map);
    const byKey = new Map(g.nodes.map((n) => [n.key, n]));
    for (let i = 0; i < 400; i++) tick(g.nodes, g.links, byKey, 1 - i / 440);
    return { ...g, byKey };
  }, [map]);

  const redraw = useCallback(() => setFrame((f) => f + 1), []);

  // Moving a bubble wakes the layout up; it runs until it settles again.
  const kick = useCallback((to = 0.3) => {
    if (!graph) return;
    alpha.current = Math.max(alpha.current, to);
    if (raf.current) return;
    const loop = () => {
      tick(graph.nodes, graph.links, graph.byKey, alpha.current);
      alpha.current *= drag.current?.mode === "node" ? 1 : 0.97;
      redraw();
      raf.current = alpha.current > 0.004 ? requestAnimationFrame(loop) : 0;
    };
    raf.current = requestAnimationFrame(loop);
  }, [graph, redraw]);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  const fit = useCallback(() => {
    if (!graph || !size.w) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of graph.nodes) {
      x0 = Math.min(x0, n.x - n.r - 40); x1 = Math.max(x1, n.x + n.r + 40);
      y0 = Math.min(y0, n.y - n.r - 10); y1 = Math.max(y1, n.y + n.r + 28);
    }
    const k = clamp(Math.min(size.w / (x1 - x0), size.h / (y1 - y0)) * 0.92, 0.3, 1.3);
    setView({ k, x: size.w / 2 - ((x0 + x1) / 2) * k, y: size.h / 2 - ((y0 + y1) / 2) * k });
  }, [graph, size]);

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [graph]);
  useEffect(() => {
    if (!fitted.current && size.w && graph) { fitted.current = true; fit(); }
  }, [size, graph, fit]);

  const zoomBy = useCallback((f: number, cx: number, cy: number) => {
    setView((v) => {
      const k = clamp(v.k * f, 0.3, 4);
      return { k, x: cx - ((cx - v.x) * k) / v.k, y: cy - ((cy - v.y) * k) / v.k };
    });
  }, []);

  // Wheel zoom needs a non-passive listener so the page doesn't scroll too.
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const b = el.getBoundingClientRect();
      zoomBy(Math.exp(-e.deltaY * 0.0015), e.clientX - b.left, e.clientY - b.top);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [graph, zoomBy]);

  const local = (e: React.PointerEvent) => {
    const b = svgRef.current!.getBoundingClientRect();
    return { x: e.clientX - b.left, y: e.clientY - b.top };
  };

  function down(e: React.PointerEvent, key?: string) {
    if (e.button !== 0) return;
    svgRef.current?.setPointerCapture(e.pointerId);
    const p = local(e);
    pointers.current.set(e.pointerId, p);
    const v = view;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      if (drag.current?.mode === "node") graph!.byKey.get(drag.current.key)!.fixed = false;
      drag.current = { mode: "pinch", d: Math.hypot(a.x - b.x, a.y - b.y) || 1, k: v.k, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, vx: v.x, vy: v.y };
    } else if (key) {
      graph!.byKey.get(key)!.fixed = true;
      drag.current = { mode: "node", key, sx: p.x, sy: p.y, moved: false };
    } else {
      drag.current = { mode: "pan", sx: p.x, sy: p.y, vx: v.x, vy: v.y };
    }
  }

  function move(e: React.PointerEvent) {
    const d = drag.current;
    if (!d || !pointers.current.has(e.pointerId)) return;
    const p = local(e);
    pointers.current.set(e.pointerId, p);
    const v = view;
    if (d.mode === "node") {
      if (!d.moved && Math.hypot(p.x - d.sx, p.y - d.sy) < 4) return;
      d.moved = true;
      const n = graph!.byKey.get(d.key)!;
      n.x = (p.x - v.x) / v.k; n.y = (p.y - v.y) / v.k;
      kick(0.25);
      redraw();
    } else if (d.mode === "pan") {
      setView({ ...v, x: d.vx + p.x - d.sx, y: d.vy + p.y - d.sy });
    } else {
      const [a, b] = [...pointers.current.values()];
      const k = clamp((d.k * Math.hypot(a.x - b.x, a.y - b.y)) / d.d, 0.3, 4);
      const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      setView({ k, x: cx - ((d.cx - d.vx) * k) / d.k, y: cy - ((d.cy - d.vy) * k) / d.k });
    }
  }

  function up(e: React.PointerEvent) {
    pointers.current.delete(e.pointerId);
    const d = drag.current;
    if (d?.mode === "node") {
      graph!.byKey.get(d.key)!.fixed = false;
      if (!d.moved) setSel(d.key);
      kick(0.1);
    }
    drag.current = null;
    if (pointers.current.size === 1) {
      const [p] = [...pointers.current.values()];
      drag.current = { mode: "pan", sx: p.x, sy: p.y, vx: view.x, vy: view.y };
    }
  }

  // What a bubble is joined to: hovering one lights it and its links, and dims the rest.
  const near = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const l of graph?.links || []) {
      if (!m.has(l.a)) m.set(l.a, new Set());
      if (!m.has(l.b)) m.set(l.b, new Set());
      m.get(l.a)!.add(l.b); m.get(l.b)!.add(l.a);
    }
    return m;
  }, [graph]);
  const focus = hover || sel;
  const lit = new Set([focus, ...(near.get(focus) || [])]);
  const dim = (k: string) => !!hover && !lit.has(k);

  const v = view;
  const labelsOn = v.k > 0.65;
  const chip = (key: string, label: string) => <button key={key} type="button" className="fchip" onClick={() => setSel(key)}>{label}</button>;

  function side() {
    const n = graph!.byKey.get(sel);
    if (!n) return null;
    if (n.kind === "method") {
      return (
        <>
          <p className="eyebrow">Method for the whole exercise</p>
          <h2>{map!.method.label}</h2>
          {map!.method.idea && <Prose text={map!.method.idea} />}
          {map!.steps.length > 0 && (
            <ol className="smsteps">
              {map!.steps.map((t) => <li key={t.id}><button type="button" className="linkbtn" onClick={() => setSel("s:" + t.id)}>{t.label}</button><Prose text={t.text} /></li>)}
            </ol>
          )}
          {map!.cases.length > 0 && <div className="smused"><span className="note">Special cases</span>{map!.cases.map((c) => chip("c:" + c.id, c.label))}</div>}
          <div className="smused"><span className="note">Parts</span>{map!.parts.map((p) => chip("p:" + p.id, p.label))}</div>
          <p className="note">Drag the bubbles, scroll or pinch to zoom, and click one to open it.</p>
        </>
      );
    }
    if (n.kind === "step") {
      const i = map!.steps.findIndex((t) => t.id === n.id);
      const t = map!.steps[i];
      const cases = map!.cases.filter((c) => c.step === t.id);
      const last = i === map!.steps.length - 1;
      const ends = last ? map!.parts.filter((p) => !p.case) : [];
      return (
        <>
          <p className="eyebrow">Step {i + 1} of {map!.steps.length}</p>
          <h2>{t.label}</h2>
          <Prose text={t.text} />
          {cases.length > 0 && <div className="smused"><span className="note">Special cases from here</span>{cases.map((c) => chip("c:" + c.id, c.label))}</div>}
          {ends.length > 0 && <div className="smused"><span className="note">Parts solved this way</span>{ends.map((p) => chip("p:" + p.id, p.label))}</div>}
          <div className="actions">
            <button className="btn ghost sm" type="button" onClick={() => setSel(i ? "s:" + map!.steps[i - 1].id : "m")}>{i ? "Previous step" : "Method"}</button>
            {!last && <button className="btn sm" type="button" onClick={() => setSel("s:" + map!.steps[i + 1].id)}>Next step</button>}
          </div>
        </>
      );
    }
    if (n.kind === "case") {
      const c = map!.cases.find((x) => x.id === n.id)!;
      const from = map!.steps.find((t) => t.id === c.step);
      const parts = map!.parts.filter((p) => p.case === c.id);
      return (
        <>
          <p className="eyebrow">Special case</p>
          <h2>{c.label}</h2>
          {c.when && <div className="smhint"><b>When</b><Prose text={c.when} /></div>}
          {c.theory && <div className="smhint"><b>Extra theory</b><Prose text={c.theory} /></div>}
          {c.steps.length > 0 && <div className="smhint"><b>Extra solution</b><ol className="smsteps">{c.steps.map((x, i) => <li key={i}><Prose text={x} /></li>)}</ol></div>}
          <div className="smused"><span className="note">Branches off</span>{from ? chip("s:" + from.id, from.label) : chip("m", map!.method.label)}</div>
          {parts.length > 0 && <div className="smused"><span className="note">Parts</span>{parts.map((p) => chip("p:" + p.id, p.label))}</div>}
        </>
      );
    }
    const p = map!.parts.find((x) => x.id === n.id)!;
    const c = map!.cases.find((x) => x.id === p.case);
    const s = shown[p.id] || 0;
    const more = () => setShown((o) => ({ ...o, [p.id]: s + (s === 0 && !p.key ? 2 : 1) }));
    return (
      <>
        <p className="eyebrow">Part</p>
        <h2>{p.label}</h2>
        <div className="smused"><span className="note">Solve it with</span>{chip("m", map!.method.label)}{c && chip("c:" + c.id, c.label)}</div>
        {s === 0 && <p className="note">Try it with the method first, then check yourself.</p>}
        {s >= 1 && p.key && <div className="smhint"><b>Key numbers</b><Prose text={p.key} /></div>}
        {s >= 2 && <div className="smans"><b>Answer</b><Prose text={p.answer} /></div>}
        {s < 2 && (
          <div className="actions">
            <button className="btn sm" type="button" onClick={more}>{s === 0 && p.key ? "Show key numbers" : "Show answer"}</button>
            {s === 0 && p.key && <button className="linkbtn" type="button" onClick={() => setShown((o) => ({ ...o, [p.id]: 2 }))}>Show answer</button>}
          </div>
        )}
      </>
    );
  }

  return (
    <div className="smap" hidden={!active}>
      <div className="smgraph">
        <svg ref={svgRef} className="smsvg" onPointerDown={(e) => down(e)} onPointerMove={move} onPointerUp={up} onPointerCancel={up} role="group" aria-label="Solve map graph">
          {size.w > 0 && <g transform={`translate(${v.x},${v.y}) scale(${v.k})`}>
            {graph.links.map((l) => {
              const a = graph.byKey.get(l.a)!, b = graph.byKey.get(l.b)!;
              const on = lit.has(l.a) && lit.has(l.b) && (l.a === focus || l.b === focus);
              return <line key={l.a + ">" + l.b} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className={"smlink" + (on ? " on" : "") + (hover && !on ? " dim" : "")} />;
            })}
            {graph.nodes.map((n) => {
              const solved = n.kind === "part" && (shown[n.id] || 0) >= 2;
              const stepNo = n.kind === "step" ? map.steps.findIndex((t) => t.id === n.id) + 1 : 0;
              return (
                <g
                  key={n.key}
                  className={"smnode " + n.kind + (solved ? " solved" : "") + (n.key === sel ? " sel" : "") + (dim(n.key) ? " dim" : "")}
                  transform={`translate(${n.x},${n.y})`}
                  tabIndex={0}
                  role="button"
                  aria-label={KIND_NAME[n.kind] + ": " + n.label}
                  aria-pressed={n.key === sel}
                  onPointerDown={(e) => { e.stopPropagation(); down(e, n.key); }}
                  onPointerEnter={(e) => { if (e.pointerType === "mouse") setHover(n.key); }}
                  onPointerLeave={() => setHover((h) => (h === n.key ? null : h))}
                  onFocus={() => setHover(null)}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSel(n.key); } }}
                >
                  <circle r={n.r + 7} className="halo" />
                  <circle r={n.r} className="dot" />
                  {stepNo > 0 && <text className="num" dy="0.35em">{stepNo}</text>}
                  {(labelsOn || n.kind === "method" || lit.has(n.key)) && <text className="lab" y={n.r + 15}>{short(n.label)}</text>}
                </g>
              );
            })}
          </g>}
        </svg>
        <div className="smtools">
          <button type="button" className="smtool" aria-label="Zoom in" onClick={() => zoomBy(1.25, size.w / 2, size.h / 2)}>+</button>
          <button type="button" className="smtool" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.25, size.w / 2, size.h / 2)}>−</button>
          <button type="button" className="smtool" aria-label="Fit the map" title="Fit the map" onClick={fit}>
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>
          </button>
        </div>
        <div className="smlegend" aria-hidden="true">
          {(["method", "step", "case", "part"] as Kind[]).filter((k) => k !== "case" || map.cases.length).map((k) => <span key={k}><i className={k} />{KIND_NAME[k]}</span>)}
        </div>
      </div>
      <aside className="smside" aria-live="polite">{side()}</aside>
    </div>
  );
}

// Maths Solve opens here: a Solve Map per exercise, like Obsidian's graph view. With
// several exercises, tabs switch between their maps; each fills in when Claude is done.
export default function SolveMap(props: {
  title: string;
  task: string;
  maps: MapSlot[];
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
}) {
  const { maps, streaming, onClose } = props;
  const [at, setAt] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const cur = maps[at] || maps[0];
  const map = cur?.map || null;

  useEffect(() => {
    boxRef.current?.querySelector<HTMLElement>(".wsclose")?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const wait = (x: MapSlot | undefined) => (
    <div className="smwait">
      {x?.err && maps.length > 1 ? <div className="msg bad" role="alert">{x.err}</div>
        : streaming ? <><span className="spin" aria-hidden="true" /><p className="note">Claude is finding the method and building the map…</p></>
        : <p className="note">No map this time.</p>}
    </div>
  );

  return (
    <div className="overlay wsover" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sheet ws" role="dialog" aria-modal="true" aria-labelledby="smTitle" ref={boxRef}>
        <div className="wshead">
          <div className="wstitle">
            <h1 id="smTitle">{props.title}</h1>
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
            {map && <button className="btn ghost sm" type="button" onClick={() => props.onPin(map.parts.map((p) => p.label).join("\n\n"))} title="Pin the exercise to the screen">Pin exercise</button>}
            {streaming ? <button className="btn ghost sm" type="button" onClick={props.onStop}>Stop</button> : map && <button className="btn ghost sm" type="button" onClick={props.onCopy}>{props.copyLbl}</button>}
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
        {maps.length > 1 && (
          <div className="smtabs" role="tablist" aria-label="Exercises">
            {maps.map((x, i) => (
              <button key={i} type="button" role="tab" aria-selected={i === at} className={"smtab" + (i === at ? " on" : "")} onClick={() => setAt(i)}>
                {!x.map && !x.err && streaming && <span className="spin" aria-hidden="true" />}
                {x.err && <span className="bad" aria-label="failed">!</span>}
                <span className="lab">{x.task}</span>
              </button>
            ))}
          </div>
        )}
        {maps.map((x, i) => (x.map ? <MapView key={i} map={x.map} active={i === at} /> : null))}
        {!map && wait(cur)}
      </div>
    </div>
  );
}
