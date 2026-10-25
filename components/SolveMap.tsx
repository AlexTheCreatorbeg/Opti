"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { SolveMap as MapData } from "@/lib/solveMap";
import Prose from "./Prose";

type Sel = { kind: "general" } | { kind: "part"; id: string } | { kind: "theory"; id: string };
const key = (s: Sel) => (s.kind === "general" ? "g" : s.kind[0] + ":" + s.id);
interface Edge { from: string; to: string; d: string }

// Maths Solve opens here: the solution as a graph of bubbles. The general method
// at the top, a bubble for each part under it, and the theory the parts share at
// the bottom, joined by lines. Picking a bubble shows it in the side panel, where
// a part's steps come one at a time so the student can try first.
export default function SolveMap(props: {
  title: string;
  task: string;
  map: MapData | null; // null while Claude writes it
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
  const { map, streaming, onClose } = props;
  const [sel, setSel] = useState<Sel>({ kind: "general" });
  const [shown, setShown] = useState<Record<string, number>>({}); // steps revealed per part; past the last = the answer too
  const [edges, setEdges] = useState<Edge[]>([]);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const boxRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    boxRef.current?.querySelector<HTMLElement>(".wsclose")?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  // The lines: measured from the bubbles once they are laid out, again on resize.
  const measure = useCallback(() => {
    const el = innerRef.current;
    if (!el || !map) return setEdges([]);
    const at = (k: string) => el.querySelector<HTMLElement>(`[data-node="${CSS.escape(k)}"]`);
    const line = (from: string, to: string): Edge | null => {
      const a = at(from), b = at(to);
      if (!a || !b) return null;
      const x1 = a.offsetLeft + a.offsetWidth / 2, y1 = a.offsetTop + a.offsetHeight;
      const x2 = b.offsetLeft + b.offsetWidth / 2, y2 = b.offsetTop;
      const m = (y1 + y2) / 2;
      return { from, to, d: `M${x1},${y1} C${x1},${m} ${x2},${m} ${x2},${y2}` };
    };
    const out = [
      ...map.parts.map((p) => line("g", "p:" + p.id)),
      ...map.parts.flatMap((p) => p.theory.map((t) => line("p:" + p.id, "t:" + t))),
    ].filter((x): x is Edge => !!x);
    setEdges(out);
    setSize({ w: el.scrollWidth, h: el.scrollHeight });
  }, [map]);

  useLayoutEffect(() => {
    measure();
    const el = innerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure]);

  // What the picked bubble is joined to, so it and its lines light up.
  const lit = new Set<string>([key(sel)]);
  if (map) {
    if (sel.kind === "general") map.parts.forEach((p) => lit.add("p:" + p.id));
    if (sel.kind === "part") { lit.add("g"); map.parts.find((p) => p.id === sel.id)?.theory.forEach((t) => lit.add("t:" + t)); }
    if (sel.kind === "theory") map.parts.filter((p) => p.theory.includes(sel.id)).forEach((p) => lit.add("p:" + p.id));
  }
  const node = (s: Sel, label: string, cls: string, sub?: string) => (
    <button
      type="button"
      key={key(s)}
      data-node={key(s)}
      className={"smnode " + cls + (key(s) === key(sel) ? " sel" : lit.has(key(s)) ? " lit" : "")}
      aria-pressed={key(s) === key(sel)}
      onClick={() => setSel(s)}
    >
      <span className="lab">{label}</span>
      {sub && <small>{sub}</small>}
    </button>
  );

  const exercise = map ? map.parts.map((p) => p.label).join("\n\n") : "";

  function side() {
    if (!map) return null;
    if (sel.kind === "general") {
      return (
        <>
          <p className="eyebrow">Method for every part</p>
          <h2>{map.general.label}</h2>
          {map.general.idea && <Prose text={map.general.idea} />}
          {map.general.steps.length > 0 && <Prose text={map.general.steps.map((x, i) => `${i + 1}. ${x}`).join("\n")} />}
          <p className="note">Pick a part below the method to see how it works with real numbers.</p>
        </>
      );
    }
    if (sel.kind === "theory") {
      const t = map.theory.find((x) => x.id === sel.id);
      if (!t) return null;
      const used = map.parts.filter((p) => p.theory.includes(t.id));
      return (
        <>
          <p className="eyebrow">Theory</p>
          <h2>{t.label}</h2>
          <Prose text={t.text} />
          {used.length > 0 && (
            <div className="smused">
              <span className="note">Used in</span>
              {used.map((p) => <button key={p.id} type="button" className="fchip" onClick={() => setSel({ kind: "part", id: p.id })}>{p.label}</button>)}
            </div>
          )}
        </>
      );
    }
    const p = map.parts.find((x) => x.id === sel.id);
    if (!p) return null;
    const n = shown[p.id] || 0;
    const done = n > p.steps.length;
    const more = (to: number) => setShown((s) => ({ ...s, [p.id]: to }));
    return (
      <>
        <p className="eyebrow">Part</p>
        <h2>{p.label}</h2>
        {p.hint && <div className="smhint"><b>Hint</b><Prose text={p.hint} /></div>}
        {n > 0 && <ol className="smsteps">{p.steps.slice(0, n).map((x, i) => <li key={i}><Prose text={x} /></li>)}</ol>}
        {done && <div className="smans"><b>Answer</b><Prose text={p.answer} /></div>}
        {!done && (
          <div className="actions">
            <button className="btn sm" type="button" onClick={() => more(n + 1)}>{n < p.steps.length ? (n ? "Next step" : "Show first step") : "Show answer"}</button>
            <button className="linkbtn" type="button" onClick={() => more(p.steps.length + 1)}>Show everything</button>
          </div>
        )}
        {p.theory.length > 0 && (
          <div className="smused">
            <span className="note">Theory</span>
            {p.theory.map((id) => {
              const t = map.theory.find((x) => x.id === id);
              return t ? <button key={id} type="button" className="fchip" onClick={() => setSel({ kind: "theory", id })}>{t.label}</button> : null;
            })}
          </div>
        )}
      </>
    );
  }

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
            {map && <button className="btn ghost sm" type="button" onClick={() => props.onPin(exercise)} title="Pin the exercise to the screen">Pin exercise</button>}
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
        {map ? (
          <div className="smap">
            <div className="smgraph">
              <div className="sminner" ref={innerRef}>
                <svg className="smlines" width={size.w} height={size.h} aria-hidden="true">
                  {edges.map((e) => <path key={e.from + ">" + e.to} d={e.d} className={lit.has(e.from) && lit.has(e.to) ? "on" : ""} />)}
                </svg>
                <div className="smrow">{node({ kind: "general" }, map.general.label, "gen", map.title)}</div>
                <div className="smrow">
                  {map.parts.map((p) => node({ kind: "part", id: p.id }, p.label, "part" + ((shown[p.id] || 0) > p.steps.length ? " solved" : "")))}
                </div>
                {map.theory.length > 0 && <div className="smrow">{map.theory.map((t) => node({ kind: "theory", id: t.id }, t.label, "theory"))}</div>}
              </div>
            </div>
            <aside className="smside" aria-live="polite">{side()}</aside>
          </div>
        ) : (
          <div className="smwait">
            {streaming ? <><span className="spin" aria-hidden="true" /><p className="note">Claude is solving the exercise and building the map…</p></> : <p className="note">No map this time.</p>}
          </div>
        )}
      </div>
    </div>
  );
}
