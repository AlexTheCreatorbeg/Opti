"use client";

import { useEffect, useRef, useState } from "react";
import { SLOTS, TEMPLATES, slotBoxes, swapBlocks, templateOf, trackCount, tracks, type Layout, type Sizes, type TemplateKey } from "@/lib/layout";
import { joinParts, splitTasks, type PartKey } from "@/lib/solveParts";
import Prose from "./Prose";
import TutorChat from "./TutorChat";

const PIN_ICON = <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 17v5M9 3h6l-1 6 3 3v2H7v-2l3-3z" /></svg>;
const NUM: Record<PartKey, string> = { exercise: "?", formulas: "1", practice: "2", solution: "3" };
const MIN_TRACK = 90; // px: the smallest a column or row can be dragged to

// The blocks of a layout in their slots. Drag a block by its header onto another
// to swap them, or use the arrow buttons. Used by the workspace and by Settings.
export function Board({ layout, onLayout, label, body, extra, writing = [], max, onMax, compact = false }: {
  layout: Layout;
  onLayout: (l: Layout) => void;
  label: (k: PartKey) => string;
  body: (k: PartKey) => React.ReactNode;
  extra?: (k: PartKey) => React.ReactNode; // buttons in a block's header
  writing?: PartKey[];
  max?: PartKey | null; // one block enlarged to the whole board
  onMax?: (k: PartKey | null) => void;
  compact?: boolean; // Settings' small preview
}) {
  const [dragging, setDragging] = useState<PartKey | null>(null);
  const [over, setOver] = useState<PartKey | null>(null);
  const [live, setLive] = useState<Sizes | null>(null); // track sizes while a border is dragged
  const boardRef = useRef<HTMLDivElement>(null);
  const t = templateOf(layout.template);
  const stack = t.key === "stack";
  const shown = max ? [max] : layout.order;
  const move = (k: PartKey, step: number) => {
    const i = layout.order.indexOf(k), j = i + step;
    if (j >= 0 && j < layout.order.length) onLayout(swapBlocks(layout, k, layout.order[j]));
  };
  const withSizes = (s: Sizes | undefined): Layout => {
    const rest = { ...layout.sizes };
    delete rest[t.key];
    return { ...layout, sizes: s ? { ...rest, [t.key]: s } : rest };
  };
  const tr = tracks(live ? withSizes(live) : layout);
  const boxes = slotBoxes(t.key);
  const count = trackCount(t.key);

  // Drag a block's border: the tracks on either side of that grid
  // line trade space (Stack: the row just gets taller or shorter). Sizes are read
  // in px from the browser, so they stay exact as fr weights.
  function resize(e: React.PointerEvent, axis: "cols" | "rows", line: number) {
    const el = boardRef.current;
    if (!el || e.button !== 0) return;
    e.preventDefault();
    const cs = getComputedStyle(el);
    const px = (v: string) => v.split(" ").map(parseFloat);
    const start: Sizes = { cols: px(cs.gridTemplateColumns), rows: px(cs.gridTemplateRows) };
    if (start.cols.length !== count.cols || start.rows.length !== count.rows) return;
    const from = axis === "cols" ? e.clientX : e.clientY;
    let cur: Sizes | null = null;
    const onMove = (ev: PointerEvent) => {
      const d = (axis === "cols" ? ev.clientX : ev.clientY) - from;
      const list = start[axis].slice();
      if (stack) list[line] = Math.max(MIN_TRACK, start.rows[line] + d);
      else {
        const a = start[axis][line], b = start[axis][line + 1];
        list[line] = Math.min(Math.max(MIN_TRACK, a + d), a + b - MIN_TRACK);
        list[line + 1] = a + b - list[line];
      }
      cur = { ...start, [axis]: list };
      setLive(cur);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      document.body.classList.remove("resizing", "resizing-rows");
      setLive(null);
      if (cur) onLayout(withSizes(cur));
    };
    document.body.classList.add("resizing");
    if (axis === "rows") document.body.classList.add("resizing-rows");
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }
  const sized = !!layout.sizes?.[t.key];
  // A handle on each inner border of a block. Top and left move the same grid line
  // as the neighbour's bottom and right border, so either side can be grabbed.
  const handle = (side: "left" | "right" | "top" | "bottom", line: number) => (
    <span
      key={side}
      className={"rsz r-" + side}
      aria-hidden="true"
      title={`Drag to resize${sized ? ". Double-click to reset" : ""}`}
      onPointerDown={(e) => resize(e, side === "left" || side === "right" ? "cols" : "rows", line)}
      onDoubleClick={() => sized && onLayout(withSizes(undefined))}
    />
  );

  return (
    <div
      ref={boardRef}
      className={"board" + (compact ? " compact" : "") + (max ? " maxed" : "") + (sized || live ? " sized" : "") + " t-" + t.key}
      style={max ? undefined : { gridTemplateAreas: t.areas, gridTemplateColumns: tr.cols, gridTemplateRows: tr.rows }}
    >
      {shown.map((k) => {
        const i = layout.order.indexOf(k);
        const box = boxes[i];
        return (
          <section
            key={k}
            className={"block" + (over === k && dragging && dragging !== k ? " over" : "") + (dragging === k ? " lifted" : "")}
            style={max ? undefined : { gridArea: SLOTS[i] }}
            aria-label={label(k)}
            onDragOver={(e) => { if (dragging) { e.preventDefault(); setOver(k); } }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver((o) => (o === k ? null : o)); }}
            onDrop={(e) => { e.preventDefault(); if (dragging && dragging !== k) onLayout(swapBlocks(layout, dragging, k)); setDragging(null); setOver(null); }}
          >
            <header
              className="blockhead"
              draggable={!max}
              onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", k); setDragging(k); }}
              onDragEnd={() => { setDragging(null); setOver(null); }}
              title={max ? undefined : "Drag onto another block to swap them"}
            >
              {!max && <span className="grip" aria-hidden="true">⠿</span>}
              <span className="num" aria-hidden="true">{NUM[k]}</span>
              <h3>{label(k)}</h3>
              {writing.includes(k) && <span className="spin" aria-label="Being written" />}
              <span className="blockbtns">
                {extra?.(k)}
                {!max && (
                  <>
                    <button type="button" className="ib" disabled={i === 0} aria-label={`Move ${label(k)} back`} title="Move back" onClick={() => move(k, -1)}>‹</button>
                    <button type="button" className="ib" disabled={i === layout.order.length - 1} aria-label={`Move ${label(k)} forward`} title="Move forward" onClick={() => move(k, 1)}>›</button>
                  </>
                )}
                {onMax && (
                  <button type="button" className="ib" aria-label={max ? "Show all blocks" : `Enlarge ${label(k)}`} title={max ? "Show all blocks" : "Enlarge"} onClick={() => onMax(max ? null : k)}>
                    {max ? "⤡" : "⤢"}
                  </button>
                )}
              </span>
            </header>
            <div className="blockbody">{body(k)}</div>
            {!max && box.c0 > 0 && handle("left", box.c0 - 1)}
            {!max && box.c1 < count.cols - 1 && handle("right", box.c1)}
            {!max && box.r0 > 0 && handle("top", box.r0 - 1)}
            {!max && (stack || box.r1 < count.rows - 1) && handle("bottom", box.r1)}
          </section>
        );
      })}
    </div>
  );
}

export function TemplatePicker({ value, onPick }: { value: TemplateKey; onPick: (t: TemplateKey) => void }) {
  return (
    <div className="tpicks" role="radiogroup" aria-label="Layout">
      {TEMPLATES.map((t) => (
        <button key={t.key} type="button" role="radio" aria-checked={value === t.key} title={t.desc} onClick={() => onPick(t.key)}>
          <span className={"tmini t-" + t.key} aria-hidden="true" style={{ gridTemplateAreas: t.areas, gridTemplateColumns: t.cols.replace(/minmax\(0,([^)]+)\)/g, "$1") }}>
            {SLOTS.map((s) => <i key={s} style={{ gridArea: s }} />)}
          </span>
          {t.name}
        </button>
      ))}
    </div>
  );
}

// Solve (and Learn) open here: almost the whole screen, the answer split into blocks.
export default function SolveWorkspace(props: {
  title: string;
  task: string;
  parts: Record<PartKey, string>;
  writing: PartKey[];
  streaming: boolean;
  status: string;
  err: string;
  tnote: string;
  label: (k: PartKey) => string;
  layout: Layout;
  isDefault: boolean;
  onLayout: (l: Layout) => void;
  onSaveDefault: () => void;
  onResetLayout: () => void;
  onPin: (md: string) => void;
  onCopy: () => void;
  copyLbl: string;
  onStop: () => void;
  onClose: () => void;
  // The homework timer for this solve: shown in the header, started and stopped by hand.
  timer?: { time: string; running: boolean; onToggle: () => void; onFinish: (done: boolean) => void } | null;
  // The tutor chat: the subject's name and the language Claude answers in.
  tutor: { subject: string; lang: "lt" | "en" };
}) {
  const { writing, streaming } = props;
  const [max, setMax] = useState<PartKey | null>(null);
  // Several tasks solved together: buttons switch the blocks between them (-1 = all at once).
  const tasks = splitTasks(props.parts);
  const [ex, setEx] = useState(0);
  const at = tasks && ex >= 0 ? Math.min(ex, tasks.length - 1) : -1;
  const parts = tasks && at >= 0 ? tasks[at].parts : props.parts;
  const boxRef = useRef<HTMLDivElement>(null);
  const onClose = props.onClose;

  useEffect(() => {
    boxRef.current?.querySelector<HTMLElement>(".wsclose")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (max) setMax(null);
      else onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, max]);

  const waiting = (k: PartKey) => (
    <p className="note waiting">{streaming && writing.includes(k) ? "Writing…" : streaming ? "Waiting to start…" : "Nothing here."}</p>
  );

  return (
    <div className="overlay wsover" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sheet ws" role="dialog" aria-modal="true" aria-labelledby="wsTitle" ref={boxRef}>
        <div className="wshead">
          <div className="wstitle">
            <h1 id="wsTitle">{props.title}</h1>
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
          <TemplatePicker value={props.layout.template} onPick={(t) => props.onLayout({ ...props.layout, template: t })} />
          <div className="actions">
            {!props.isDefault && (
              <>
                <button className="btn ghost sm" type="button" onClick={props.onSaveDefault} title="Open every solution like this">Save as default</button>
                <button className="linkbtn" type="button" onClick={props.onResetLayout}>Reset</button>
              </>
            )}
            {streaming ? <button className="btn ghost sm" type="button" onClick={props.onStop}>Stop</button> : <button className="btn ghost sm" type="button" onClick={props.onCopy}>{props.copyLbl}</button>}
            <button type="button" className="x wsclose" aria-label="Close" onClick={onClose}>×</button>
          </div>
        </div>
        {tasks && (
          <div className="wstasks" role="group" aria-label="Exercises">
            {tasks.map((t, i) => (
              <button key={i} type="button" className="fchip" aria-pressed={at === i} title={t.title} onClick={() => setEx(i)}>
                <b>{i + 1}</b> {t.title.length > 40 ? t.title.slice(0, 40) + "…" : t.title}
              </button>
            ))}
            <button type="button" className="fchip" aria-pressed={at === -1} onClick={() => setEx(-1)}>All</button>
          </div>
        )}
        {(props.status || props.err || props.tnote) && (
          <div className="wsmsgs">
            {props.status && <div className="status"><span className="spin" aria-hidden="true" /><span>{props.status}</span></div>}
            {props.err && <div className="msg bad" role="alert">{props.err}</div>}
            {props.tnote && <div className="msg warn" role="status">{props.tnote}</div>}
          </div>
        )}
        <Board
          layout={props.layout}
          onLayout={props.onLayout}
          label={props.label}
          writing={writing}
          max={max}
          onMax={setMax}
          extra={(k) => k === "exercise" && parts.exercise ? (
            <button type="button" className="ib" aria-label="Pin the exercise to the screen" title="Pin to screen" onClick={() => props.onPin(parts.exercise)}>{PIN_ICON}</button>
          ) : null}
          body={(k) => (parts[k] ? <Prose text={parts[k]} /> : waiting(k))}
        />
        <TutorChat subject={props.tutor.subject} lang={props.tutor.lang} chatKey={String(at)} exercise={parts.exercise} solution={joinParts({ formulas: parts.formulas, practice: parts.practice, solution: parts.solution })} ready={!!parts.exercise.trim()} />
      </div>
    </div>
  );
}
