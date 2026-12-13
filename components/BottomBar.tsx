"use client";

import { useEffect, useRef, useState } from "react";
import type { SavedResult } from "@/lib/types";

// The toolbar fixed at the bottom of the page: Add homework, and Tasks (the Solves made
// lately, each one opens again).

const svg = (d: React.ReactNode, size = 20) => <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">{d}</svg>;
// a camera with a plus: add homework
const ADD = <><path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.5-2h6l1.5 2h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z" /><path d="M12 10v6M9 13h6" /></>;
// three linked bubbles: solve maps
const MAPS = <><circle cx="12" cy="6" r="2.6" /><circle cx="6" cy="17.5" r="2.6" /><circle cx="18" cy="17.5" r="2.6" /><path d="M10.7 8.3 7.3 15.2M13.3 8.3l3.4 6.9M8.6 17.5h6.8" /></>;

// "5 min ago", "yesterday", "12 Nov".
function ago(t: number) {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d === 1) return "yesterday";
  if (d < 7) return `${d} days ago`;
  return new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

const count = (x: unknown) => (Array.isArray(x) ? x.length : x ? 1 : 0);

export default function BottomBar({ hidden, history, busy, adding, onAdd, onOpen }: {
  hidden: boolean; // a sheet covers the page: the bar steps aside
  history: SavedResult[]; // newest first
  busy: boolean; // a Solve is being written: opening another waits
  adding: boolean; // Add homework is reading a photo
  onAdd: () => void;
  onOpen: (r: SavedResult) => void;
}) {
  const [open, setOpen] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);

  // A click outside closes the Tasks list.
  useEffect(() => {
    if (!open) return;
    const on = (e: PointerEvent) => { if (!barRef.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", on);
    return () => document.removeEventListener("pointerdown", on);
  }, [open]);

  return (
    <div className={"obar" + (open ? " open-tasks" : "")} ref={barRef} hidden={hidden} onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }} role="region" aria-label="Toolbar">
      {open && (
        <section className="obpanel obtasks" aria-label="Recent solve maps">
          <header className="obhead">
            <b>Recent solves</b>
            <span className="note">{history.length ? `${history.length} saved on this device` : ""}</span>
          </header>
          {history.length ? (
            <ul className="oblist">
              {history.map((r) => (
                <li key={r.at + r.subject + r.task}>
                  <button type="button" className="obtask" disabled={busy} onClick={() => { setOpen(false); onOpen(r); }}>
                    <span className="sw" style={{ background: "#111111" }} aria-hidden="true" />
                    <span className="txt">
                      <b>{r.task || r.title}</b>
                      <small>Solve map{count(r.map) > 1 ? ` · ${count(r.map)} exercises` : ""} · {ago(r.at)}</small>
                    </span>
                    <span className="go" aria-hidden="true">→</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="obempty">No solve maps yet. Solve an exercise and it shows up here, ready to open again.</p>
          )}
          {busy && history.length > 0 && <p className="obempty">A Solve is being written. Open these when it&apos;s done.</p>}
        </section>
      )}
      <div className="obrow">
        <button type="button" className="obbtn add" onClick={() => { setOpen(false); onAdd(); }} disabled={adding}>
          {adding ? <span className="spin" aria-hidden="true" /> : svg(ADD)}
          <span className="lab">Add homework</span>
        </button>
        <button type="button" className="obbtn" aria-expanded={open} onClick={() => setOpen(!open)}>
          {svg(MAPS)}
          <span className="lab">Tasks</span>
          {history.length > 0 && <span className="obcount">{history.length}</span>}
        </button>
      </div>
    </div>
  );
}
