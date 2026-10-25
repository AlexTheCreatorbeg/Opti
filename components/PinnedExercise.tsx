"use client";

import { useEffect, useRef } from "react";
import Prose from "./Prose";

export interface Pin {
  title: string;
  md: string;
  x: number;
  y: number;
  w: number;
  h: number; // 0: as tall as the exercise, until the student resizes it
  min: boolean;
}

// The visible page size (innerWidth can grow on phones when something sticks out).
const vw = () => document.documentElement.clientWidth || innerWidth;
const vh = () => document.documentElement.clientHeight || innerHeight;
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

// Keeps the panel's header on screen after a drag or a window resize.
export function fitPin(p: Pin): Pin {
  const w = Math.min(p.w, vw() - 16);
  return { ...p, w, x: clamp(p.x, 8, vw() - w - 8), y: clamp(p.y, 8, vh() - 52) };
}

export function newPin(title: string, md: string, old: Pin | null): Pin {
  const w = Math.min(380, vw() - 32);
  return fitPin(old ? { ...old, title, md, min: false } : { title, md, w, h: 0, x: vw() - w - 16, y: 96, min: false });
}

// An exercise pinned on top of the page: drag it by its header, resize it from the
// corner, fold it to a bar. It stays put while you scroll and switch tabs.
// `save` is true when a move or resize is finished and worth keeping on this device.
export default function PinnedExercise({ pin, onChange, onClose }: { pin: Pin; onChange: (p: Pin, save: boolean) => void; onClose: () => void }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  const pinRef = useRef(pin);
  useEffect(() => { pinRef.current = pin; });

  useEffect(() => {
    const onResize = () => onChange(fitPin(pinRef.current), true);
    addEventListener("resize", onResize);
    return () => removeEventListener("resize", onResize);
  }, [onChange]);

  // Saves the size after the student resizes it from the corner (the browser then
  // sets the box's inline width and height; growing with its content doesn't).
  useEffect(() => {
    const el = boxRef.current;
    if (!el || pin.min) return;
    let t: ReturnType<typeof setTimeout> | null = null;
    const ro = new ResizeObserver(() => {
      if (t) clearTimeout(t);
      t = setTimeout(() => {
        const p = pinRef.current;
        const w = Math.round(parseFloat(el.style.width) || p.w), h = Math.round(parseFloat(el.style.height) || p.h);
        if (Math.abs(w - p.w) > 2 || Math.abs(h - p.h) > 2) onChange({ ...p, w, h }, true);
      }, 250);
    });
    ro.observe(el);
    return () => { ro.disconnect(); if (t) clearTimeout(t); };
  }, [pin.min, onChange]);

  function down(e: React.PointerEvent) {
    if ((e.target as HTMLElement).closest("button")) return;
    drag.current = { dx: e.clientX - pin.x, dy: e.clientY - pin.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e: React.PointerEvent) {
    const d = drag.current;
    if (d) onChange(fitPin({ ...pin, x: e.clientX - d.dx, y: e.clientY - d.dy }), false);
  }
  function up() {
    if (!drag.current) return;
    drag.current = null;
    onChange(pin, true);
  }
  // Arrow keys on the header move it too.
  function key(e: React.KeyboardEvent) {
    const step = e.shiftKey ? 40 : 10;
    const d = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] } as Record<string, number[]>)[e.key];
    if (!d) return;
    e.preventDefault();
    onChange(fitPin({ ...pin, x: pin.x + d[0], y: pin.y + d[1] }), true);
  }

  return (
    <div
      className={"pinned" + (pin.min ? " min" : "")}
      role="region"
      aria-label={"Pinned exercise: " + pin.title}
      ref={boxRef}
      style={{ left: pin.x, top: pin.y, width: pin.w, height: pin.min || !pin.h ? undefined : pin.h }}
    >
      <div className="pinhead" tabIndex={0} title="Drag to move (or use the arrow keys)" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key}>
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 17v5M9 3h6l-1 6 3 3v2H7v-2l3-3z" /></svg>
        <b>{pin.title}</b>
        <button type="button" aria-label={pin.min ? "Expand" : "Fold"} title={pin.min ? "Expand" : "Fold"} onClick={() => onChange({ ...pin, min: !pin.min }, true)}>{pin.min ? "+" : "–"}</button>
        <button type="button" aria-label="Unpin" title="Unpin" onClick={onClose}>×</button>
      </div>
      {!pin.min && <Prose text={pin.md} className="prose pinbody" />}
    </div>
  );
}
