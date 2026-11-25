"use client";

import { useEffect, useRef, useState } from "react";
import { painter, readStream } from "@/lib/client";
import type { SavedResult } from "@/lib/types";
import Prose from "./Prose";

// The toolbar fixed at the bottom of every page: the study assistant (opens into a
// prompt box with its chat above it), Add homework, and Tasks (the Solves made lately,
// each one opens again). The assistant only talks, like the tutor in Solve: it gets the
// subject names and the page's name, nothing else from Opti.

interface Msg { role: "user" | "assistant"; text: string; err?: string }
type Panel = "ai" | "tasks" | null;

const svg = (d: React.ReactNode, size = 20) => <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">{d}</svg>;
// a four-point sparkle: the assistant
const SPARK = <><path d="M12 3.5c.6 3.9 2.6 5.9 6.5 6.5-3.9.6-5.9 2.6-6.5 6.5-.6-3.9-2.6-5.9-6.5-6.5 3.9-.6 5.9-2.6 6.5-6.5z" /><path d="M18.5 15.5c.3 1.6 1.1 2.4 2.5 2.6-1.4.3-2.2 1.1-2.5 2.6-.3-1.5-1.1-2.3-2.5-2.6 1.4-.2 2.2-1 2.5-2.6z" /></>;
// a camera with a plus: add homework
const ADD = <><path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.5-2h6l1.5 2h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z" /><path d="M12 10v6M9 13h6" /></>;
// three linked bubbles: solve maps
const MAPS = <><circle cx="12" cy="6" r="2.6" /><circle cx="6" cy="17.5" r="2.6" /><circle cx="18" cy="17.5" r="2.6" /><path d="M10.7 8.3 7.3 15.2M13.3 8.3l3.4 6.9M8.6 17.5h6.8" /></>;
// a calculator: the calculator layer
export const CALC = <><rect x="5" y="3" width="14" height="18" rx="2.5" /><path d="M8.5 7h7M8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01M8.5 15h.01M12 15h.01M15.5 15h.01M8.5 18h.01M12 18h.01M15.5 18h.01" /></>;
const SEND = <><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" /></>;

const ASKS = ["Explain a topic simply", "Quiz me with 3 questions", "How should I study for a test?", "Plan one hour of study for me"];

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

// What kind of Solve an entry is, for its second line.
function kindOf(r: SavedResult) {
  const n = (x: unknown) => (Array.isArray(x) ? x.length : x ? 1 : 0);
  if (r.map) { const k = n(r.map); return `Solve map${k > 1 ? ` · ${k} exercises` : ""}`; }
  if (r.phys) { const k = n(r.phys); return `Physics solution${k > 1 ? ` · ${k} exercises` : ""}`; }
  return "Solution";
}

export default function BottomBar({ hidden, page, subjects, history, busy, adding, claudeOk, calcOpen, onCalc, onAdd, onOpen }: {
  hidden: boolean; // a sheet covers the page: the bar steps aside, keeping its chat
  page: string; // the page's name, for the assistant
  subjects: { code: string; name: string; color: string }[];
  history: SavedResult[]; // newest first
  busy: boolean; // a Solve is being written: opening another waits
  adding: boolean; // Add homework is reading a photo
  claudeOk: boolean;
  calcOpen: boolean; // the calculator layer is showing
  onCalc: () => void; // opens or closes it
  onAdd: () => void;
  onOpen: (r: SavedResult) => void;
}) {
  const [panel, setPanel] = useState<Panel>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const ctlRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => () => ctlRef.current?.abort(), []);
  useEffect(() => { if (panel === "ai") inputRef.current?.focus(); }, [panel]);
  useEffect(() => { const el = listRef.current; if (el) el.scrollTop = el.scrollHeight; }, [msgs, panel]);
  // A click outside closes the Tasks list (the chat stays open until closed).
  useEffect(() => {
    if (panel !== "tasks") return;
    const on = (e: PointerEvent) => { if (!barRef.current?.contains(e.target as Node)) setPanel(null); };
    document.addEventListener("pointerdown", on);
    return () => document.removeEventListener("pointerdown", on);
  }, [panel]);

  async function send(text: string) {
    const q = text.trim();
    if (!q || sending || !claudeOk) return;
    const history = msgs.filter((m) => !m.err).concat({ role: "user", text: q });
    setDraft("");
    setMsgs((m) => m.concat({ role: "user", text: q }, { role: "assistant", text: "" }));
    setSending(true);
    const ctl = new AbortController();
    ctlRef.current = ctl;
    let latest = "";
    const show = (t: string, err = "") => setMsgs((m) => m.slice(0, -1).concat({ role: "assistant", text: t, err }));
    const p = painter(() => show(latest));
    const res = await readStream(
      { kind: "assistant", page, subjects: subjects.map((s) => `${s.name} (${s.code})`).join(", "), messages: history.map((m) => ({ role: m.role, text: m.text })) },
      ctl.signal,
      (t) => { latest = t; p.schedule(); },
      "/api/tutor",
    );
    p.stop();
    if (res.text === null) show(latest, res.err || "Stopped.");
    else show(res.text, res.err);
    ctlRef.current = null;
    setSending(false);
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === "Escape") { e.nativeEvent.stopImmediatePropagation(); setPanel(null); return; }
    if (e.key === "Enter" && !e.shiftKey && (e.target as HTMLElement).tagName === "TEXTAREA") { e.preventDefault(); send(draft); }
  }

  const color = (code: string) => subjects.find((s) => s.code === code)?.color || "var(--muted)";

  return (
    <div className={"obar" + (panel ? " open-" + panel : "")} ref={barRef} hidden={hidden} onKeyDown={onKey} role="region" aria-label="Toolbar">
      {panel === "ai" && msgs.length > 0 && (
        <section className="obpanel obchat" aria-label="Study assistant">
          <header className="obhead">
            <b>Study assistant</b>
            {!sending && <button type="button" className="linkbtn" onClick={() => setMsgs([])}>New chat</button>}
          </header>
          <div className="oblist" ref={listRef} aria-live="polite">
            {msgs.map((m, i) => (
              <div key={i} className={"tutormsg " + (m.role === "user" ? "me" : "ai")}>
                {m.role === "user" ? <Prose text={m.text} />
                  : m.text ? <Prose text={m.text} />
                  : sending && i === msgs.length - 1 ? <span className="tutortyping" aria-label="Writing"><i /><i /><i /></span>
                  : null}
                {m.err && <p className="tutorerr" role="alert">{m.err}</p>}
              </div>
            ))}
          </div>
        </section>
      )}

      {panel === "tasks" && (
        <section className="obpanel obtasks" aria-label="Recent solve maps">
          <header className="obhead">
            <b>Recent solves</b>
            <span className="note">{history.length ? `${history.length} saved on this device` : ""}</span>
          </header>
          {history.length ? (
            <ul className="oblist">
              {history.map((r) => (
                <li key={r.at + r.subject + r.task}>
                  <button type="button" className="obtask" disabled={busy} onClick={() => { setPanel(null); onOpen(r); }}>
                    <span className="sw" style={{ background: color(r.subject) }} aria-hidden="true" />
                    <span className="txt">
                      <b>{r.task || r.title}</b>
                      <small>{r.subject} · {kindOf(r)} · {ago(r.at)}</small>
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

      {panel === "ai" ? (
        <form className="obrow obprompt" onSubmit={(e) => { e.preventDefault(); send(draft); }}>
          {msgs.length === 0 && (
            <div className="obasks">
              {ASKS.map((a) => <button key={a} type="button" className="fchip" disabled={!claudeOk || sending} onClick={() => send(a)}>{a}</button>)}
            </div>
          )}
          <div className="obfield">
            <span className="obspark" aria-hidden="true">{svg(SPARK, 18)}</span>
            <textarea
              ref={inputRef}
              rows={1}
              value={draft}
              maxLength={4000}
              placeholder={claudeOk ? "Ask about your studies…" : "Claude isn't connected"}
              aria-label="Ask the study assistant"
              onChange={(e) => setDraft(e.target.value)}
            />
            <button type="button" className="ib obx" aria-label="Close the assistant" title="Close" onClick={() => setPanel(null)}>×</button>
            {sending
              ? <button type="button" className="obsend stop" aria-label="Stop" title="Stop" onClick={() => ctlRef.current?.abort()}><i /></button>
              : <button type="submit" className="obsend" aria-label="Send" title="Send" disabled={!draft.trim() || !claudeOk}>{svg(SEND, 18)}</button>}
          </div>
        </form>
      ) : (
        <div className="obrow">
          <button type="button" className="obai" onClick={() => setPanel("ai")} aria-label="AI assistant">
            <span className="obspark" aria-hidden="true">{svg(SPARK, 18)}</span>
            <span className="lab">AI assistant</span>
            <span className="hint">Ask anything…</span>
            {msgs.length > 0 && <i className="obdot" aria-hidden="true" />}
          </button>
          <button type="button" className="obbtn add" onClick={() => { setPanel(null); onAdd(); }} disabled={adding}>
            {adding ? <span className="spin" aria-hidden="true" /> : svg(ADD)}
            <span className="lab">Add homework</span>
          </button>
          <button type="button" className="obbtn" aria-expanded={panel === "tasks"} onClick={() => setPanel(panel === "tasks" ? null : "tasks")}>
            {svg(MAPS)}
            <span className="lab">Tasks</span>
            {history.length > 0 && <span className="obcount">{history.length}</span>}
          </button>
          <button type="button" className="obbtn calcbtn" aria-pressed={calcOpen} aria-label="Calculator" title="Calculator" onClick={() => { setPanel(null); onCalc(); }}>
            {svg(CALC)}
            <span className="lab">Calculator</span>
          </button>
        </div>
      )}
    </div>
  );
}
