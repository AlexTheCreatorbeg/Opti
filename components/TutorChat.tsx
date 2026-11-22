"use client";

import { useEffect, useRef, useState } from "react";
import { painter, readStream } from "@/lib/client";
import Prose from "./Prose";

// The tutor chat in every Solve: a button in the corner opens a small chat that
// helps with the exercise on the screen. The tutor only sees that exercise and its
// solution, and only answers in words: it can't change or read anything in Opti.

interface Msg { role: "user" | "assistant"; text: string; err?: string }

const CHAT_ICON = <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.4A8 8 0 1 1 21 12z" /><path d="M8.5 10.5h7M8.5 13.5h4.5" /></svg>;

const ASKS = {
  lt: ["Paaiškink užduotį paprastai", "Duok užuominą", "Paaiškink pirmą žingsnį", "Parodyk visą sprendimą"],
  en: ["Explain the exercise simply", "Give me a hint", "Explain the first step", "Show me the full solution"],
};

// Opens the tutor chat on the screen and asks it this question (the "Check yourself"
// questions after a Solve use it). With an answer still being written, the question
// waits in the box instead.
const ASK_EVENT = "opti:ask-tutor";
export function askTutor(text: string) {
  window.dispatchEvent(new CustomEvent(ASK_EVENT, { detail: text }));
}

export default function TutorChat({ subject, lang, chatKey, exercise, solution, ready, asks }: {
  subject: string;
  lang: "lt" | "en";
  chatKey: string; // one chat per exercise
  exercise: string;
  solution: string;
  ready: boolean; // false until the exercise text is known
  asks?: string[]; // the quick questions, when the usual ones don't fit
}) {
  const [open, setOpen] = useState(false);
  const [chats, setChats] = useState<Record<string, Msg[]>>({});
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const ctlRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const msgs = chats[chatKey] || [];

  useEffect(() => () => ctlRef.current?.abort(), []);
  // askTutor from elsewhere on the screen: open, then send (or leave it in the box).
  const askRef = useRef<(q: string) => void>(() => {});
  useEffect(() => {
    askRef.current = (q: string) => {
      setOpen(true);
      if (busy || !ready) setDraft(q);
      else send(q);
    };
  });
  useEffect(() => {
    const on = (e: Event) => { const q = (e as CustomEvent).detail; if (typeof q === "string" && q.trim()) askRef.current(q); };
    window.addEventListener(ASK_EVENT, on);
    return () => window.removeEventListener(ASK_EVENT, on);
  }, []);
  useEffect(() => { if (open) inputRef.current?.focus(); }, [open, chatKey]);
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chats, chatKey, open]);

  const setMsgs = (key: string, f: (m: Msg[]) => Msg[]) => setChats((c) => ({ ...c, [key]: f(c[key] || []) }));

  async function send(text: string) {
    const q = text.trim();
    if (!q || busy || !ready) return;
    const key = chatKey;
    const history = msgs.filter((m) => !m.err).concat({ role: "user", text: q });
    setDraft("");
    setMsgs(key, (m) => m.concat({ role: "user", text: q }, { role: "assistant", text: "" }));
    setBusy(true);
    const ctl = new AbortController();
    ctlRef.current = ctl;
    let latest = "";
    const show = (t: string, err = "") => setMsgs(key, (m) => m.slice(0, -1).concat({ role: "assistant", text: t, err }));
    const p = painter(() => show(latest));
    const res = await readStream(
      { subject, lang, exercise, solution, messages: history.map((m) => ({ role: m.role, text: m.text })) },
      ctl.signal,
      (t) => { latest = t; p.schedule(); },
      "/api/tutor",
    );
    p.stop();
    if (res.text === null) show(latest, res.err || "Stopped.");
    else show(res.text, res.err);
    ctlRef.current = null;
    setBusy(false);
  }

  function key(e: React.KeyboardEvent) {
    // Escape closes the chat, not the whole Solve. React listens on the document, like
    // the Solve's own Escape handler, so only stopImmediatePropagation keeps that from running.
    if (e.key === "Escape") { e.nativeEvent.stopImmediatePropagation(); setOpen(false); return; }
    if (e.key === "Enter" && !e.shiftKey && (e.target as HTMLElement).tagName === "TEXTAREA") { e.preventDefault(); send(draft); }
  }

  if (!open) {
    return (
      <button type="button" className="tutorfab" onClick={() => setOpen(true)} aria-label="Ask the tutor">
        {CHAT_ICON}<span>Ask the tutor</span>
        {msgs.length > 0 && <i className="tutordot" aria-hidden="true" />}
      </button>
    );
  }

  return (
    <section className="tutor" role="complementary" aria-label="Tutor" onKeyDown={key}>
      <header className="tutorhead">
        <span className="tutorav" aria-hidden="true">{CHAT_ICON}</span>
        <div className="tutorwho">
          <b>Tutor</b>
          <span className="note">Helps with this exercise only</span>
        </div>
        {msgs.length > 0 && !busy && <button type="button" className="linkbtn" onClick={() => setMsgs(chatKey, () => [])}>New chat</button>}
        <button type="button" className="ib" aria-label="Minimise" title="Minimise" onClick={() => setOpen(false)}>–</button>
      </header>
      <div className="tutorlist" ref={listRef} aria-live="polite">
        {msgs.length === 0 && (
          <div className="tutorhi">
            <p>Hi! I&apos;m your tutor for this exercise. Ask about anything you don&apos;t get, ask for a hint, or ask for the whole solution.</p>
            <div className="tutorasks">
              {(asks || ASKS[lang]).map((a) => <button key={a} type="button" className="fchip" disabled={!ready || busy} onClick={() => send(a)}>{a}</button>)}
            </div>
            {!ready && <p className="note">Wait until the exercise is read…</p>}
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={"tutormsg " + (m.role === "user" ? "me" : "ai")}>
            {m.role === "user" ? <p>{m.text}</p>
              : m.text ? <Prose text={m.text} />
              : busy && i === msgs.length - 1 ? <span className="tutortyping" aria-label="Writing"><i /><i /><i /></span>
              : null}
            {m.err && <p className="tutorerr" role="alert">{m.err}</p>}
          </div>
        ))}
      </div>
      <form className="tutorform" onSubmit={(e) => { e.preventDefault(); send(draft); }}>
        <textarea
          ref={inputRef}
          className="field"
          rows={1}
          value={draft}
          maxLength={4000}
          placeholder="Ask about the exercise…"
          aria-label="Your question"
          onChange={(e) => setDraft(e.target.value)}
        />
        {busy
          ? <button type="button" className="btn ghost sm" onClick={() => ctlRef.current?.abort()}>Stop</button>
          : <button type="submit" className="btn sm" disabled={!draft.trim() || !ready}>Send</button>}
      </form>
    </section>
  );
}
