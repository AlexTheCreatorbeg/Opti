"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isWhole, mapToMd, splitExercise, type MapSlot, type SolveMap as MapData } from "@/lib/solveMap";
import Prose, { Maths } from "./Prose";
import { plainTex } from "@/lib/tex";
import TutorChat from "./TutorChat";
import CheckYourself from "./CheckYourself";
import MathPicture from "./MathPicture";
import { Example, Rules, useRulePick } from "./StepWork";
import { getSolveLayout, type SolveLayout } from "@/lib/solveLayout";

type Kind = "method" | "case" | "part";
interface Node { key: string; kind: Kind; id: string; label: string; parent: string | null; r: number; x: number; y: number }
interface Link { a: string; b: string }
type Drag =
  | { mode: "node"; key: string; sx: number; sy: number; moved: boolean; ox: number; oy: number }
  | { mode: "pan"; sx: number; sy: number; vx: number; vy: number }
  | { mode: "pinch"; d: number; k: number; cx: number; cy: number; vx: number; vy: number };

const RADIUS: Record<Kind, number> = { method: 30, case: 16, part: 9 };
const KIND_NAME: Record<Kind, string> = { method: "General solution", case: "Special case", part: "Part" };
// The bubble of an exercise without parts (its one part has no label).
const WHOLE = "Exercise";
const SIDE_KEY = "opti.solvemap.side2"; // the solution panel's width (2: it starts bigger now)
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const ease = (t: number) => 1 - Math.pow(1 - t, 3);

// The graph, laid out in fixed places so no label sits on another: the General
// solution in the middle, the special cases (and the parts the general solution
// covers) in a ring around it, each with its own slice of the circle, and the parts of
// a case fanned out further along that slice.
function build(map: MapData) {
  const nodes: Node[] = [];
  const links: Link[] = [];
  const add = (kind: Kind, id: string, label: string, parent: string | null, x: number, y: number) => {
    // A part's label sits inside its bubble, so the bubble grows with the label.
    const r = kind === "part" ? clamp(13 + plainTex(label).length * 4.5, 22, 36) : RADIUS[kind];
    nodes.push({ key: kind === "method" ? "m" : kind[0] + ":" + id, kind, id, label, parent, r, x, y });
    if (parent) links.push({ a: parent, b: nodes[nodes.length - 1].key });
  };
  add("method", "", "General solution", null, 0, 0);
  const ring = [
    ...map.cases.map((c) => ({ kind: "case" as const, id: c.id, label: c.label, kids: map.parts.filter((p) => p.case === c.id) })),
    ...map.parts.filter((p) => !p.case).map((p) => ({ kind: "part" as const, id: p.id, label: p.label || WHOLE, kids: [] as typeof map.parts })),
  ];
  const weight = (t: (typeof ring)[number]) => 1 + 0.7 * t.kids.length;
  const total = ring.reduce((s, t) => s + weight(t), 0) || 1;
  const r1 = Math.max(170, ring.length * 30);
  const r2 = r1 + 120;
  let start = -Math.PI / 2 - (Math.PI * weight(ring[0] || { kids: [] } as never)) / total;
  for (const t of ring) {
    const span = (2 * Math.PI * weight(t)) / total;
    const mid = start + span / 2;
    start += span;
    add(t.kind, t.id, t.label, "m", Math.cos(mid) * r1, Math.sin(mid) * r1);
    const n = t.kids.length;
    const gap = n > 1 ? Math.min(0.55, (span * 0.85) / (n - 1)) : 0;
    t.kids.forEach((p, i) => {
      const a = mid + (i - (n - 1) / 2) * gap;
      add("part", p.id, p.label || WHOLE, "c:" + t.id, Math.cos(a) * r2, Math.sin(a) * r2);
    });
  }
  return { nodes, links };
}

// One exercise's map. It starts as the one big General solution bubble; clicking it
// opens the explanation in the panel and splits the bubble into the special cases.
// Drag a bubble to move it, drag the background to move around, scroll or pinch to zoom.
// slot: the map's teaching and picture, which arrive on their own (see MapSlot);
// writing: Claude is still working on them.
type View = "m" | "short" | "formulas";
const ICON = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const VIEWS: { key: View; label: string; hint: string; icon: React.ReactNode }[] = [
  { key: "m", label: "General solution", hint: "Main theory, every rule and a really simple example", icon: <svg viewBox="0 0 24 24" {...ICON}><circle cx="12" cy="12" r="3.2" /><circle cx="12" cy="12" r="8.5" opacity=".45" /></svg> },
  { key: "short", label: "Short solution", hint: "Just the formulas, step by step", icon: <svg viewBox="0 0 24 24" {...ICON}><path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" /></svg> },
  { key: "formulas", label: "Formulas", hint: "Every formula of this topic, to learn from", icon: <svg viewBox="0 0 24 24" {...ICON}><path d="M18 5H7l5 7-5 7h11" /></svg> },
];

// One picker at the top of the panel, always in reach: it opens a short list of the
// three views. It stays stuck to the top while the panel scrolls.
function ViewPicker({ views, now, onPick }: { views: typeof VIEWS; now: { view: View | null; kind: string; label: string }; onPick: (v: View) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const cur = VIEWS.find((x) => x.key === now.view);
  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as globalThis.Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); box.current?.querySelector<HTMLElement>(".vpbtn")?.focus(); } };
    document.addEventListener("pointerdown", out);
    document.addEventListener("keydown", esc, true);
    box.current?.querySelector<HTMLElement>(".vpopt.on, .vpopt")?.focus();
    return () => { document.removeEventListener("pointerdown", out); document.removeEventListener("keydown", esc, true); };
  }, [open]);
  function arrows(e: React.KeyboardEvent) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const opts = [...(box.current?.querySelectorAll<HTMLElement>(".vpopt") || [])];
    const i = opts.indexOf(document.activeElement as HTMLElement);
    opts[(i + (e.key === "ArrowDown" ? 1 : opts.length - 1)) % opts.length]?.focus();
  }
  return (
    <div className={"vpick" + (open ? " open" : "")} ref={box}>
      <button type="button" className="vpbtn" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="vpico" aria-hidden="true">{cur ? cur.icon : <svg viewBox="0 0 24 24" {...ICON}><circle cx="12" cy="12" r="3.2" /></svg>}</span>
        <span className="vptxt">
          <small>{now.kind}</small>
          <b><Maths text={now.label} /></b>
        </span>
        <svg className="vpcaret" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" {...ICON}><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {open && (
        <div className="vpmenu" role="listbox" aria-label="What to see" onKeyDown={arrows}>
          {views.map((x) => (
            <button key={x.key} type="button" role="option" aria-selected={x.key === now.view} className={"vpopt" + (x.key === now.view ? " on" : "")} onClick={() => { setOpen(false); onPick(x.key); }}>
              <span className="vpico" aria-hidden="true">{x.icon}</span>
              <span className="vptxt"><b>{x.label}</b><small>{x.hint}</small></span>
              {x.key === now.view && <svg className="vpcheck" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" {...ICON}><path d="m5 12 5 5 9-10" /></svg>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// check: "Check yourself", shown at the end of the General solution.
function MapView({ map, slot, writing, active, sideW, onSideW, check, cond, layout }: { map: MapData; slot: MapSlot; writing: boolean; active: boolean; sideW: number; onSideW: (w: number) => void; check: React.ReactNode; cond: React.ReactNode; layout: SolveLayout }) {
  const rules = useRulePick();
  const [open, setOpen] = useState(false);
  const [grow, setGrow] = useState(0); // 0 → 1 while the bubble splits open
  const [sel, setSel] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [shown, setShown] = useState<Record<string, number>>({}); // per part: 1 = key numbers shown, 2 = answer too
  const [moved, setMoved] = useState<Record<string, { x: number; y: number }>>({}); // bubbles you dragged
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const boxRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const fitted = useRef(false);
  const drag = useRef<Drag | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const raf = useRef(0);

  const graph = useMemo(() => {
    const g = build(map);
    return { ...g, byKey: new Map(g.nodes.map((n) => [n.key, n])) };
  }, [map]);
  // Where a bubble is drawn: its place (or where you dragged it), and while the map
  // splits open, part of the way out from the middle.
  const at = (n: Node) => {
    const p = moved[n.key] || n;
    const g = n.kind === "method" ? 1 : ease(grow);
    return { x: p.x * g, y: p.y * g };
  };
  const nodes = open ? graph.nodes : graph.nodes.slice(0, 1);
  const links = open ? graph.links : [];

  const fit = useCallback((all = open) => {
    if (!size.w) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of all ? graph.nodes : graph.nodes.slice(0, 1)) {
      const p = moved[n.key] || n;
      x0 = Math.min(x0, p.x - n.r - 70); x1 = Math.max(x1, p.x + n.r + 70);
      y0 = Math.min(y0, p.y - n.r - 16); y1 = Math.max(y1, p.y + n.r + 40);
    }
    const k = clamp(Math.min(size.w / (x1 - x0), size.h / (y1 - y0)) * 0.92, 0.3, 1.4);
    setView({ k, x: size.w / 2 - ((x0 + x1) / 2) * k, y: size.h / 2 - ((y0 + y1) / 2) * k });
  }, [graph, size, open, moved]);

  // Opening: the cases and parts grow out of the big bubble into their places.
  function openUp() {
    setSel("m");
    if (open) return;
    setOpen(true);
    fit(true);
    let t0 = 0;
    const step = (t: number) => {
      t0 ||= t;
      const g = Math.min(1, (t - t0) / 650);
      setGrow(g);
      if (g < 1) raf.current = requestAnimationFrame(step);
    };
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) setGrow(1);
    else raf.current = requestAnimationFrame(step);
  }
  useEffect(() => () => cancelAnimationFrame(raf.current), []);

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
      drag.current = { mode: "pinch", d: Math.hypot(a.x - b.x, a.y - b.y) || 1, k: v.k, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, vx: v.x, vy: v.y };
    } else if (key) {
      const n = graph.byKey.get(key)!;
      const o = moved[key] || n;
      drag.current = { mode: "node", key, sx: p.x, sy: p.y, moved: false, ox: o.x, oy: o.y };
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
      if (d.key === "m") return; // the middle stays put; drag the background to move around
      const x = d.ox + (p.x - d.sx) / v.k, y = d.oy + (p.y - d.sy) / v.k;
      // A case takes its parts along.
      setMoved((m) => {
        const out = { ...m, [d.key]: { x, y } };
        const self = m[d.key] || graph.byKey.get(d.key)!;
        for (const kid of graph.nodes.filter((n) => n.parent === d.key)) {
          const k = m[kid.key] || kid;
          out[kid.key] = { x: k.x + x - self.x, y: k.y + y - self.y };
        }
        return out;
      });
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
  // The view picker at the top of the panel switches between the General solution, the
  // Short solution and the Formulas; the panel scrolls back to its top, and on a phone
  // (where the panel sits under the map) it is scrolled into sight.
  const sideRef = useRef<HTMLElement>(null);
  function show(view: View) {
    if (view === "m") openUp();
    else setSel(view);
    requestAnimationFrame(() => {
      const el = sideRef.current;
      if (!el) return;
      el.scrollTop = 0;
      if (window.matchMedia?.("(max-width:760px)").matches) el.scrollIntoView({ block: "start", behavior: "smooth" });
    });
  }
  // The topic's formulas; maps saved before the Formulas view only have a plain list.
  const formulas = map.formulas.length ? map.formulas : map.method.formulas.map((f) => ({ name: "", tex: f, when: "", used: true }));
  const views = VIEWS.filter((x) => x.key !== "formulas" || formulas.length > 0);
  // What the panel shows now, for the picker's button.
  const selNode = sel ? graph.byKey.get(sel) : undefined;
  const now: { view: View | null; kind: string; label: string } =
    !sel ? { view: null, kind: "Start here", label: "Choose what to see" }
    : sel === "m" || sel === "short" || sel === "formulas" ? { view: sel, kind: "Showing", label: VIEWS.find((x) => x.key === sel)!.label }
    : selNode?.kind === "case" ? { view: null, kind: "Special case", label: selNode.label }
    : { view: null, kind: "Part", label: selNode?.label || WHOLE };

  function up(e: React.PointerEvent) {
    pointers.current.delete(e.pointerId);
    const d = drag.current;
    if (d?.mode === "node" && !d.moved) pick(d.key);
    drag.current = null;
    if (pointers.current.size === 1) {
      const [p] = [...pointers.current.values()];
      drag.current = { mode: "pan", sx: p.x, sy: p.y, vx: view.x, vy: view.y };
    }
  }
  const maxSide = () => (boxRef.current?.clientWidth || 1200) - (layout === "three" ? 520 : 280);
  // The panel's width: drag the bar between the map and the panel, or use the arrow keys.
  function resizeDown(e: React.PointerEvent<HTMLDivElement>) {
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const sx = e.clientX, sw = sideW;
    const max = maxSide();
    const dir = layout === "right" ? -1 : 1; // the panel is on the left there
    const mv = (ev: PointerEvent) => onSideW(clamp(sw - dir * (ev.clientX - sx), 260, max));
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
  const chip = (key: string, label: string) => <button key={key} type="button" className="fchip" onClick={() => pick(key)}><Maths text={label} /></button>;

  function side() {
    if (!sel) {
      return (
        <>
          <p className="eyebrow">Start here</p>
          <h2>General solution</h2>
          <p className="note">Click the big bubble in the middle. It opens the main theory, every rule the method uses and a really simple example, and splits into the special cases.</p>
          <div className="actions"><button className="btn sm" type="button" onClick={openUp}>Open the general solution</button></div>
        </>
      );
    }
    if (sel === "short") {
      return (
        <>
          <p className="eyebrow"><Maths text={map.method.label} /></p>
          <h2>Short solution</h2>
          <p className="note">Just the formulas, in order. Open the general solution for the full explanation.</p>
          <ol className="shsteps">
            {map.steps.map((t, i) => (
              <li key={t.id}>
                <span className="shi">{i + 1}</span>
                <div className="shbody">
                  <b><Maths text={t.label} /></b>
                  <div className="shf"><Prose text={t.text} /></div>
                  {t.why && <div className="shwhy"><Prose text={t.why} /></div>}
                </div>
              </li>
            ))}
          </ol>
          {map.cases.length > 0 && (
            <div className="smhint">
              <b>Special cases</b>
              <ul className="shcases">
                {map.cases.map((c) => (
                  <li key={c.id}>
                    <button type="button" className="fchip" onClick={() => pick("c:" + c.id)}><Maths text={c.label} /></button>
                    {c.steps[0] ? <Prose text={c.steps.join(" ")} /> : c.when && <Prose text={c.when} />}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      );
    }
    if (sel === "formulas") {
      const used = formulas.some((f) => !f.used);
      return (
        <>
          <p className="eyebrow">{map.title}</p>
          <h2>Formulas</h2>
          <p className="note">Every formula of this topic, to learn from.{used ? " The ones marked “used here” are in this exercise." : ""}</p>
          <ul className="fmlist">
            {formulas.map((f, i) => (
              <li key={i} className={"fm" + (f.used && used ? " used" : "")}>
                {(f.name || (f.used && used)) && (
                  <div className="fmhead">
                    {f.name && <b><Maths text={f.name} /></b>}
                    {f.used && used && <span className="fmtag">used here</span>}
                  </div>
                )}
                <div className="fmtex"><Prose text={f.tex} /></div>
                {f.when && <div className="fmwhen"><Prose text={f.when} /></div>}
              </li>
            ))}
          </ul>
        </>
      );
    }
    const n = graph.byKey.get(sel);
    if (!n) return null;
    if (n.kind === "method") {
      const w = slot.work;
      const idea = w?.idea || map.method.idea;
      return (
        <>
          <p className="eyebrow"><Maths text={map.method.label} /></p>
          <h2>General solution</h2>
          {(idea || map.method.formulas.length > 0) && (
            <div className="smhint">
              <b>Main theory</b>
              {idea && <Prose text={idea} />}
              {!w && map.method.formulas.length > 0 && <Prose text={map.method.formulas.map((f) => "- " + f).join("\n")} />}
            </div>
          )}
          {slot.diagram && <MathPicture d={slot.diagram} />}
          {w && <Rules work={w} on={rules.on} onPick={rules.pick} />}
          {w && <Example work={w} on={rules.on} onPick={rules.pick} />}
          {!w && writing && (slot.work === undefined || slot.diagram === undefined) && (
            <div className="status"><span className="spin" aria-hidden="true" /><span>Writing every rule, a really simple example{slot.diagram === undefined ? " and a picture" : ""}…</span></div>
          )}
          {!w && slot.workErr && <p className="note">{slot.workErr}</p>}
          {!w && map.method.example && (
            <div className="smhint smeasy">
              <b>Really simple example</b>
              <Prose text={map.method.example} />
              {map.method.exampleSteps.length > 0 && <ol className="smsteps">{map.method.exampleSteps.map((x, i) => <li key={i}><Prose text={x} /></li>)}</ol>}
            </div>
          )}
          {map.cases.length > 0 && <div className="smused"><span className="note">Special cases</span>{map.cases.map((c) => chip("c:" + c.id, c.label))}</div>}
          <div className="smused"><span className="note">{isWhole(map.parts) ? "Your exercise" : "Parts"}</span>{map.parts.map((p) => chip("p:" + p.id, p.label || WHOLE))}</div>
          {check}
        </>
      );
    }
    if (n.kind === "case") {
      const c = map.cases.find((x) => x.id === n.id)!;
      const parts = map.parts.filter((p) => p.case === c.id);
      return (
        <>
          <p className="eyebrow">Special case</p>
          <h2><Maths text={c.label} /></h2>
          {c.when && <div className="smhint"><b>When</b><Prose text={c.when} /></div>}
          {c.theory && <div className="smhint"><b>Extra theory</b><Prose text={c.theory} /></div>}
          {c.steps.length > 0 && <div className="smhint"><b>What changes from the general solution</b><ol className="smsteps">{c.steps.map((x, i) => <li key={i}><Prose text={x} /></li>)}</ol></div>}
          {parts.length > 0 && <div className="smused"><span className="note">{isWhole(map.parts) ? "Your exercise" : "Parts"}</span>{parts.map((p) => chip("p:" + p.id, p.label || WHOLE))}</div>}
        </>
      );
    }
    const p = map.parts.find((x) => x.id === n.id)!;
    const c = map.cases.find((x) => x.id === p.case);
    const s = shown[p.id] || 0;
    const more = () => setShown((o) => ({ ...o, [p.id]: s + (s === 0 && !p.key ? 2 : 1) }));
    return (
      <>
        <p className="eyebrow">{p.label ? `Part ${p.label}` : "Your exercise"}</p>
        {p.label || p.text ? <h2><Maths text={p.text || p.label} /></h2> : <Prose text={map.exercise} />}
        <div className="smused"><span className="note">Solve it with</span>{chip("m", "General solution")}{c && chip("c:" + c.id, c.label)}</div>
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
    <div className={"smap lay-" + layout} hidden={!active} ref={boxRef} style={{ "--side": sideW + "px" } as React.CSSProperties}>
      {cond}
      <div className="smgraph">
        <svg ref={svgRef} className="smsvg" onPointerDown={(e) => down(e)} onPointerMove={move} onPointerUp={up} onPointerCancel={up} role="group" aria-label="Solve map graph">
          <defs>
            <radialGradient id="smgrad" cx="35%" cy="30%" r="80%"><stop offset="0" stopColor="#3B8CF0" /><stop offset=".6" stopColor="#1570D6" /><stop offset="1" stopColor="#0AA2C0" /></radialGradient>
          </defs>
          {size.w > 0 && <g transform={`translate(${v.x},${v.y}) scale(${v.k})`}>
            {links.map((l) => {
              const a = at(graph.byKey.get(l.a)!), b = at(graph.byKey.get(l.b)!);
              const on = lit.has(l.a) && lit.has(l.b) && (l.a === focus || l.b === focus);
              return <line key={l.a + ">" + l.b} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className={"smlink" + (on ? " on" : "") + (hover && !on ? " dim" : "")} />;
            })}
            {nodes.map((n) => {
              const solved = n.kind === "part" && (shown[n.id] || 0) >= 2;
              return (
                <g
                  key={n.key}
                  className={"smnode " + n.kind + (solved ? " solved" : "") + (n.key === sel ? " sel" : "") + (dim(n.key) ? " dim" : "") + (n.kind === "method" && !open ? " closed" : "")}
                  transform={`translate(${at(n).x},${at(n).y})`}
                  tabIndex={0}
                  role="button"
                  aria-label={KIND_NAME[n.kind] + ": " + plainTex(n.label)}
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
        {/* Labels are HTML so MathJax can typeset them. They follow the bubbles but keep
            their size at any zoom, so they stay readable. */}
        {size.w > 0 && (
          <div className="smlabels" aria-hidden="true">
            {nodes.map((n) => {
              const p = at(n);
              // On the outer side of the bubble, so the line to the middle never runs through it.
              const above = n.kind !== "method" && p.y < -1;
              // A part's label sits inside its bubble and grows and shrinks with the zoom.
              if (n.kind === "part") {
                return (
                  <div key={n.key} className={"smlabel part in" + (dim(n.key) ? " dim" : "")} style={{ left: v.x + p.x * v.k, top: v.y + p.y * v.k, transform: `translate(-50%,-50%) scale(${v.k})` }}>
                    <Maths text={n.label} />
                  </div>
                );
              }
              return (
                <div
                  key={n.key}
                  className={"smlabel " + n.kind + (above ? " above" : "") + (dim(n.key) ? " dim" : "")}
                  style={{ left: v.x + p.x * v.k, top: v.y + (above ? p.y - n.r : p.y + n.r) * v.k + (above ? -5 : 5) }}
                >
                  <Maths text={n.label} />
                </div>
              );
            })}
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
          const max = maxSide(), d = layout === "right" ? -24 : 24;
          if (e.key === "ArrowLeft") onSideW(clamp(sideW + d, 260, max));
          if (e.key === "ArrowRight") onSideW(clamp(sideW - d, 260, max));
        }}
      />
      <aside className="smside" ref={sideRef}>
        <ViewPicker views={views} now={now} onPick={show} />
        <div className="smsidebody" aria-live="polite">{side()}</div>
      </aside>
    </div>
  );
}

// The exercise as its condition and its parts: from the map once it is ready (older
// maps hold the parts inside the condition), before that from the Notion text.
function exerciseOf(slot: MapSlot | undefined) {
  const map = slot?.map || null;
  return map && map.parts.some((p) => p.text)
    ? { condition: map.exercise, parts: map.parts.map((p) => ({ label: p.label, text: p.text })) }
    : splitExercise(map?.exercise || slot?.exercise || "");
}
// The exercise box: kept small, since the solution starts with it too; it scrolls when long.
function condBox(ex: ReturnType<typeof exerciseOf>, streaming: boolean) {
  return (
    <section className="smcond" aria-label="Exercise">
      {ex.condition && <div className="smcondmain"><p className="eyebrow">Exercise</p><Prose text={ex.condition} /></div>}
      {ex.parts.length > 0 && (
        <div className="smcondparts">
          {ex.parts.map((p, i) => <div key={i} className="smcondpart"><span className="badge">{p.label.replace(/\)$/, "")}</span><Prose text={p.text} /></div>)}
        </div>
      )}
      {!ex.condition && !ex.parts.length && <p className="note">{streaming ? "Reading the exercise from your photo…" : "No exercise text."}</p>}
    </section>
  );
}
const condText = (ex: ReturnType<typeof exerciseOf>) => [ex.condition, ...ex.parts.map((p) => `${p.label} ${p.text}`)].filter(Boolean).join("\n\n");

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
  // The tutor chat: the subject's name and the language Claude answers in.
  tutor: { subject: string; lang: "lt" | "en" };
}) {
  const { maps, streaming, onClose } = props;
  const [at, setAt] = useState(0);
  // The panel keeps the width you gave it, on this device.
  const [sideW, setSideW] = useState(() => {
    try {
      const w = Number(localStorage.getItem(SIDE_KEY));
      // The solution panel starts big: about half the screen.
      return w >= 260 ? w : Math.round(clamp(window.innerWidth * 0.46, 380, 820));
    } catch { return 480; }
  });
  const [layout] = useState<SolveLayout>(getSolveLayout);
  const boxRef = useRef<HTMLDivElement>(null);
  const cur = maps[at] || maps[0];
  const map = cur?.map || null;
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
        {!map && condBox(ex, streaming)}
        {maps.map((x, i) => (x.map ? (
          <MapView
            key={i} map={x.map} slot={x} writing={streaming} active={i === at} sideW={sideW} onSideW={changeSide}
            layout={layout} cond={condBox(exerciseOf(x), streaming)}
            check={<CheckYourself subject={props.tutor.subject} lang={props.tutor.lang} exercise={condText(exerciseOf(x))} solution={mapToMd(x.map, x.work)} ready={x.work !== undefined || !streaming} />}
          />
        ) : null))}
        {!map && (
          <div className="smwait">
            {cur?.err && maps.length > 1 ? <div className="msg bad" role="alert">{cur.err}</div>
              : streaming ? <><span className="spin" aria-hidden="true" /><p className="note">Claude is finding the method and building the map…</p></>
              : <p className="note">No map this time.</p>}
          </div>
        )}
        <TutorChat subject={props.tutor.subject} lang={props.tutor.lang} chatKey={String(at)} exercise={cond} solution={map ? mapToMd(map, cur?.work) : ""} ready={!!cond} />
      </div>
    </div>
  );
}
