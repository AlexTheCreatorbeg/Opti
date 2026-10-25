"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MapSlot, SolveMap as MapData } from "@/lib/solveMap";
import Prose, { Maths } from "./Prose";

type Kind = "method" | "case" | "part";
interface Node { key: string; kind: Kind; id: string; label: string; parent: string | null; r: number; x: number; y: number; vx: number; vy: number; fixed: boolean }
interface Link { a: string; b: string; len: number }
type Drag =
  | { mode: "node"; key: string; sx: number; sy: number; moved: boolean }
  | { mode: "pan"; sx: number; sy: number; vx: number; vy: number }
  | { mode: "pinch"; d: number; k: number; cx: number; cy: number; vx: number; vy: number };

const RADIUS: Record<Kind, number> = { method: 30, case: 16, part: 8 };
const LEN: Record<Kind, number> = { method: 0, case: 140, part: 85 };
const KIND_NAME: Record<Kind, string> = { method: "General solution", case: "Special case", part: "Part" };
const SIDE_KEY = "opti.solvemap.side";
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

// The graph: the general solution in the middle, the special cases around it, and
// each part off its case (or off the middle when the general solution covers it).
function build(map: MapData) {
  const nodes: Node[] = [];
  const links: Link[] = [];
  const add = (kind: Kind, id: string, label: string, parent: string | null) => {
    const key = kind === "method" ? "m" : kind[0] + ":" + id;
    nodes.push({ key, kind, id, label, parent, r: RADIUS[kind], x: 0, y: 0, vx: 0, vy: 0, fixed: false });
    if (parent) links.push({ a: parent, b: key, len: LEN[kind] });
  };
  add("method", "", map.method.label, null);
  map.cases.forEach((c) => add("case", c.id, c.label, "m"));
  map.parts.forEach((p) => add("part", p.id, p.label, p.case ? "c:" + p.case : "m"));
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
      const gap = a.r + b.r + 44;
      const f = (9000 * alpha) / d2 + (d < gap ? (gap - d) * 0.5 : 0);
      a.vx += (dx / d) * f; a.vy += (dy / d) * f;
      b.vx -= (dx / d) * f; b.vy -= (dy / d) * f;
    }
  }
  for (const l of links) {
    const a = byKey.get(l.a), b = byKey.get(l.b);
    if (!a || !b) continue;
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

// One exercise's map. It starts as the one big bubble; clicking it opens the general
// solution in the panel and splits the bubble into the special cases. Drag a bubble
// and the others follow, drag the background to move around, scroll or pinch to zoom.
function MapView({ map, active, sideW, onSideW }: { map: MapData; active: boolean; sideW: number; onSideW: (w: number) => void }) {
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [shown, setShown] = useState<Record<string, number>>({}); // per part: 1 = key numbers shown, 2 = answer too
  const [, setFrame] = useState(0);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const boxRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const fitted = useRef(false);
  const refit = useRef(false);
  const drag = useRef<Drag | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const alpha = useRef(0);
  const raf = useRef(0);

  const graph = useMemo(() => {
    const g = build(map);
    return { ...g, byKey: new Map(g.nodes.map((n) => [n.key, n])) };
  }, [map]);
  // Closed, only the big bubble is on the map.
  const nodes = open ? graph.nodes : graph.nodes.slice(0, 1);
  const links = open ? graph.links : [];

  const redraw = useCallback(() => setFrame((f) => f + 1), []);

  const fit = useCallback((all = open) => {
    if (!size.w) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of all ? graph.nodes : graph.nodes.slice(0, 1)) {
      x0 = Math.min(x0, n.x - n.r - 70); x1 = Math.max(x1, n.x + n.r + 70);
      y0 = Math.min(y0, n.y - n.r - 16); y1 = Math.max(y1, n.y + n.r + 40);
    }
    const k = clamp(Math.min(size.w / (x1 - x0), size.h / (y1 - y0)) * 0.92, 0.3, 1.4);
    setView({ k, x: size.w / 2 - ((x0 + x1) / 2) * k, y: size.h / 2 - ((y0 + y1) / 2) * k });
  }, [graph, size, open]);
  const fitRef = useRef(fit);
  useEffect(() => { fitRef.current = fit; }, [fit]);

  // Moving a bubble wakes the layout up; it runs until it settles again.
  const kick = useCallback((to: number, list: Node[], ls: Link[]) => {
    alpha.current = Math.max(alpha.current, to);
    cancelAnimationFrame(raf.current);
    const loop = () => {
      tick(list, ls, graph.byKey, alpha.current);
      alpha.current *= drag.current?.mode === "node" ? 1 : 0.965;
      redraw();
      if (alpha.current > 0.004) raf.current = requestAnimationFrame(loop);
      else {
        raf.current = 0;
        if (refit.current) { refit.current = false; fitRef.current(true); }
      }
    };
    raf.current = requestAnimationFrame(loop);
  }, [graph, redraw]);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  // Opening: the cases and parts burst out of the big bubble and settle around it.
  function openUp() {
    setSel("m");
    if (open) return;
    setOpen(true);
    const m = graph.nodes[0];
    graph.nodes.slice(1).forEach((n, i) => {
      const p = graph.byKey.get(n.parent || "m") || m;
      const a = i * 2.39996;
      n.x = p.x + Math.cos(a) * 6; n.y = p.y + Math.sin(a) * 6;
    });
    const k = clamp(Math.min(size.w, size.h) / 2 / (LEN.case + LEN.part + 80), 0.3, 1.4);
    setView({ k, x: size.w / 2 - m.x * k, y: size.h / 2 - m.y * k });
    refit.current = true;
    kick(1, graph.nodes, graph.links);
  }

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    // Resizing (e.g. the panel) keeps the middle of the map in the middle.
    let w0 = 0, h0 = 0;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth, h = el.clientHeight;
      if (w0 && w) setView((v) => ({ ...v, x: v.x + (w - w0) / 2, y: v.y + (h - h0) / 2 }));
      if (w) { w0 = w; h0 = h; }
      setSize({ w, h });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    if (!fitted.current && size.w) { fitted.current = true; fit(); }
  }, [size, fit]);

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
  }, [zoomBy]);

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
      if (drag.current?.mode === "node") graph.byKey.get(drag.current.key)!.fixed = false;
      drag.current = { mode: "pinch", d: Math.hypot(a.x - b.x, a.y - b.y) || 1, k: v.k, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, vx: v.x, vy: v.y };
    } else if (key) {
      graph.byKey.get(key)!.fixed = true;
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
      const n = graph.byKey.get(d.key)!;
      n.x = (p.x - v.x) / v.k; n.y = (p.y - v.y) / v.k;
      kick(0.25, nodes, links);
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

  function pick(key: string) {
    if (key === "m") openUp();
    else setSel(key);
  }

  function up(e: React.PointerEvent) {
    pointers.current.delete(e.pointerId);
    const d = drag.current;
    if (d?.mode === "node") {
      graph.byKey.get(d.key)!.fixed = false;
      if (!d.moved) pick(d.key);
      else kick(0.1, nodes, links);
    }
    drag.current = null;
    if (pointers.current.size === 1) {
      const [p] = [...pointers.current.values()];
      drag.current = { mode: "pan", sx: p.x, sy: p.y, vx: view.x, vy: view.y };
    }
  }

  // The panel's width: drag the bar between the map and the panel, or use the arrow keys.
  function resizeDown(e: React.PointerEvent<HTMLDivElement>) {
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const sx = e.clientX, sw = sideW;
    const max = (boxRef.current?.clientWidth || 1200) - 280;
    const mv = (ev: PointerEvent) => onSideW(clamp(sw - (ev.clientX - sx), 260, max));
    const end = () => { el.removeEventListener("pointermove", mv); el.removeEventListener("pointerup", end); el.removeEventListener("pointercancel", end); };
    el.addEventListener("pointermove", mv);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  }

  // What a bubble is joined to: hovering one lights it and its links, and dims the rest.
  const near = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const l of graph.links) {
      if (!m.has(l.a)) m.set(l.a, new Set());
      if (!m.has(l.b)) m.set(l.b, new Set());
      m.get(l.a)!.add(l.b); m.get(l.b)!.add(l.a);
    }
    return m;
  }, [graph]);
  const focus = hover || sel || "m";
  const lit = new Set([focus, ...(near.get(focus) || [])]);
  const dim = (k: string) => !!hover && !lit.has(k);

  const v = view;
  const labelsOn = v.k > 0.55;
  const chip = (key: string, label: string) => <button key={key} type="button" className="fchip" onClick={() => pick(key)}><Maths text={label} /></button>;
  const stepNo = (id: string) => map.steps.findIndex((t) => t.id === id) + 1;

  function side() {
    if (!sel) {
      return (
        <>
          <p className="eyebrow">Start here</p>
          <h2><Maths text={map.method.label} /></h2>
          <p className="note">Click the big bubble in the middle. It opens the main theory and the general solution for every part, and splits into the special cases.</p>
          <div className="actions"><button className="btn sm" type="button" onClick={openUp}>Open the general solution</button></div>
        </>
      );
    }
    const n = graph.byKey.get(sel);
    if (!n) return null;
    if (n.kind === "method") {
      return (
        <>
          <p className="eyebrow">General solution · every part</p>
          <h2><Maths text={map.method.label} /></h2>
          {(map.method.idea || map.method.formulas.length > 0) && (
            <div className="smhint">
              <b>Main theory</b>
              {map.method.idea && <Prose text={map.method.idea} />}
              {map.method.formulas.length > 0 && <Prose text={map.method.formulas.map((f) => "- " + f).join("\n")} />}
            </div>
          )}
          {map.steps.length > 0 && (
            <div className="smhint">
              <b>General solution</b>
              <ol className="smsteps">
                {map.steps.map((t) => <li key={t.id}><span className="smstep"><Maths text={t.label} /></span><Prose text={t.text} /></li>)}
              </ol>
            </div>
          )}
          {map.cases.length > 0 && <div className="smused"><span className="note">Special cases</span>{map.cases.map((c) => chip("c:" + c.id, c.label))}</div>}
          <div className="smused"><span className="note">Parts</span>{map.parts.map((p) => chip("p:" + p.id, p.label))}</div>
        </>
      );
    }
    if (n.kind === "case") {
      const c = map.cases.find((x) => x.id === n.id)!;
      const at = stepNo(c.step);
      const parts = map.parts.filter((p) => p.case === c.id);
      return (
        <>
          <p className="eyebrow">Special case{at ? ` · branches off step ${at}` : ""}</p>
          <h2><Maths text={c.label} /></h2>
          {c.when && <div className="smhint"><b>When</b><Prose text={c.when} /></div>}
          {c.theory && <div className="smhint"><b>Additional theory</b><Prose text={c.theory} /></div>}
          {c.steps.length > 0 && <div className="smhint"><b>Specific solution</b><ol className="smsteps">{c.steps.map((x, i) => <li key={i}><Prose text={x} /></li>)}</ol></div>}
          {parts.length > 0 && <div className="smused"><span className="note">Parts</span>{parts.map((p) => chip("p:" + p.id, p.label))}</div>}
          <div className="smused"><span className="note">Back to</span>{chip("m", map.method.label)}</div>
        </>
      );
    }
    const p = map.parts.find((x) => x.id === n.id)!;
    const c = map.cases.find((x) => x.id === p.case);
    const s = shown[p.id] || 0;
    const more = () => setShown((o) => ({ ...o, [p.id]: s + (s === 0 && !p.key ? 2 : 1) }));
    return (
      <>
        <p className="eyebrow">Part</p>
        <h2><Maths text={p.label} /></h2>
        <div className="smused"><span className="note">Solve it with</span>{chip("m", map.method.label)}{c && chip("c:" + c.id, c.label)}</div>
        {s === 0 && <p className="note">Try it with the general solution first, then check yourself.</p>}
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
    <div className="smap" hidden={!active} ref={boxRef} style={{ gridTemplateColumns: `minmax(0,1fr) 12px ${sideW}px` }}>
      <div className="smgraph">
        <svg ref={svgRef} className="smsvg" onPointerDown={(e) => down(e)} onPointerMove={move} onPointerUp={up} onPointerCancel={up} role="group" aria-label="Solve map graph">
          {size.w > 0 && <g transform={`translate(${v.x},${v.y}) scale(${v.k})`}>
            {links.map((l) => {
              const a = graph.byKey.get(l.a)!, b = graph.byKey.get(l.b)!;
              const on = lit.has(l.a) && lit.has(l.b) && (l.a === focus || l.b === focus);
              return <line key={l.a + ">" + l.b} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className={"smlink" + (on ? " on" : "") + (hover && !on ? " dim" : "")} />;
            })}
            {nodes.map((n) => {
              const solved = n.kind === "part" && (shown[n.id] || 0) >= 2;
              return (
                <g
                  key={n.key}
                  className={"smnode " + n.kind + (solved ? " solved" : "") + (n.key === sel ? " sel" : "") + (dim(n.key) ? " dim" : "") + (n.kind === "method" && !open ? " closed" : "")}
                  transform={`translate(${n.x},${n.y})`}
                  tabIndex={0}
                  role="button"
                  aria-label={KIND_NAME[n.kind] + ": " + n.label}
                  aria-pressed={n.key === sel}
                  onPointerDown={(e) => { e.stopPropagation(); down(e, n.key); }}
                  onPointerEnter={(e) => { if (e.pointerType === "mouse") setHover(n.key); }}
                  onPointerLeave={() => setHover((h) => (h === n.key ? null : h))}
                  onFocus={() => setHover(null)}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(n.key); } }}
                >
                  <circle r={n.r + 7} className="halo" />
                  <circle r={n.r} className="dot" />
                  {n.kind === "method" && !open && <circle r={n.r + 14} className="pulse" />}
                </g>
              );
            })}
          </g>}
        </svg>
        {/* Labels are HTML so MathJax can typeset them; they follow the bubbles. */}
        {size.w > 0 && (
          <div className="smlabels" aria-hidden="true">
            <div style={{ transform: `translate(${v.x}px,${v.y}px) scale(${v.k})` }}>
              {nodes.map((n) => (
                <div
                  key={n.key}
                  className={"smlabel " + n.kind + (dim(n.key) ? " dim" : "") + (labelsOn || n.kind === "method" || lit.has(n.key) ? "" : " off")}
                  style={{ left: n.x, top: n.y + n.r + 5 }}
                >
                  <Maths text={n.label} />
                </div>
              ))}
            </div>
          </div>
        )}
        <div className="smtools">
          <button type="button" className="smtool" aria-label="Zoom in" onClick={() => zoomBy(1.25, size.w / 2, size.h / 2)}>+</button>
          <button type="button" className="smtool" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.25, size.w / 2, size.h / 2)}>−</button>
          <button type="button" className="smtool" aria-label="Fit the map" title="Fit the map" onClick={() => fit()}>
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>
          </button>
        </div>
        {open && (
          <div className="smlegend" aria-hidden="true">
            {(["method", "case", "part"] as Kind[]).filter((k) => k !== "case" || map.cases.length).map((k) => <span key={k}><i className={k} />{KIND_NAME[k]}</span>)}
          </div>
        )}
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
          const max = (boxRef.current?.clientWidth || 1200) - 280;
          if (e.key === "ArrowLeft") onSideW(clamp(sideW + 24, 260, max));
          if (e.key === "ArrowRight") onSideW(clamp(sideW - 24, 260, max));
        }}
      />
      <aside className="smside" aria-live="polite">{side()}</aside>
    </div>
  );
}

// Maths Solve opens here: the exercise's condition on top, loaded first, and a Solve
// Map per exercise under it, like Obsidian's graph view. With several exercises, tabs
// switch between them; each fills in when Claude is done.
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
  // The panel keeps the width you gave it, on this device.
  const [sideW, setSideW] = useState(() => {
    try {
      const w = Number(localStorage.getItem(SIDE_KEY));
      return w >= 260 ? w : 380;
    } catch { return 380; }
  });
  const boxRef = useRef<HTMLDivElement>(null);
  const cur = maps[at] || maps[0];
  const map = cur?.map || null;
  const cond = map?.exercise || cur?.exercise || "";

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
            {cond && <button className="btn ghost sm" type="button" onClick={() => props.onPin(cond)} title="Pin the exercise to the screen">Pin exercise</button>}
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
        <section className="smcond" aria-label="Exercise">
          <p className="eyebrow">Exercise</p>
          {cond ? <Prose text={cond} /> : <p className="note">{streaming ? "Reading the exercise from your photo…" : "No exercise text."}</p>}
        </section>
        {maps.map((x, i) => (x.map ? <MapView key={i} map={x.map} active={i === at} sideW={sideW} onSideW={changeSide} /> : null))}
        {!map && (
          <div className="smwait">
            {cur?.err && maps.length > 1 ? <div className="msg bad" role="alert">{cur.err}</div>
              : streaming ? <><span className="spin" aria-hidden="true" /><p className="note">Claude is finding the method and building the map…</p></>
              : <p className="note">No map this time.</p>}
          </div>
        )}
      </div>
    </div>
  );
}
