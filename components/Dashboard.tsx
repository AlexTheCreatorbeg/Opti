"use client";

import { useEffect, useState } from "react";
import { ACT_NAME, featureInfo, type Act, type Mode, type Subject, type SubjectCode } from "@/lib/subjects";
import { dayKey, dur, shortDate, weekStart } from "@/lib/time";
import type { NoteKind, NoteRow, Session, TaskRow, TestRow } from "@/lib/types";
import Prose from "./Prose";

export type DashTab = "subjects" | "tests" | "cards" | "stats" | "timetable" | "notes";

// Ideas for a first Explore topic, so the empty page isn't a dead end.
const IDEAS = ["Spanish", "Investing basics", "Python", "Chess openings", "Psychology", "Guitar theory"];

// Notes that hold theory. Solutions, practice tests and flashcards stay in the Notebook.
const THEORY: NoteKind[] = ["theory", "formulas", "conspect", "review"];

const greeting = (h: number) => (h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening");

// A note's name without the textbook page and exercise it came from: "59 psl., 11 · Vieta's formulas" -> "Vieta's formulas".
const theoryName = (title: string) => title.split(" · ").filter((p) => !/\b(psl|p)\.|^\d+(\s*,\s*\d+)*$/i.test(p.trim())).join(" · ").trim();

// The dashboard. School: Add homework on top, then the numbers and the subjects, nothing else.
// Explore: the greeting, the learn box, the numbers, topics and recent theory.
// Everything here is read from data Opti already has.
export default function Dashboard(props: {
  mode: Mode;
  subjects: Subject[]; // this mode's
  tasks: TaskRow[] | null; // this mode's; null while Notion loads
  notionOk: boolean;
  sessions: Session[]; // this mode's
  notes: NoteRow[] | null; // this mode's
  noteKinds: Record<NoteKind, string>;
  last: { title: string; subject: SubjectCode } | null; // the last answer on this device
  busy: boolean;
  newCards: number; // flashcards not studied yet
  onTab: (t: DashTab) => void;
  onAddHomework: () => void; // the Add homework sheet (on a phone, the camera first)
  adding: boolean; // a photo is being read
  onOpen: (code: SubjectCode) => void;
  onLearn: (code: SubjectCode, ask: string, act: Act) => void;
  onAsk: (code: SubjectCode, ask: string) => void; // opens a topic with the request filled in
  onNew: (name?: string) => void;
  onShowLast: () => void;
  tests: TestRow[]; // this mode's
  onOpenTest: (id: string) => void;
}) {
  const { mode, subjects, tasks, sessions, notes } = props;
  const explore = mode === "explore";
  const [now] = useState(() => Date.now()); // the pane remounts on every visit, so this stays fresh
  const date = new Date(now);
  const byCode = (c: string) => subjects.find((s) => s.code === c);
  const lastHere = props.last && byCode(props.last.subject) ? props.last : null;

  const week = sessions.filter((x) => x.start >= weekStart(now)).reduce((t, x) => t + x.ms, 0);
  const upcoming = props.tests.filter((t) => t.status !== "Done" && t.date && t.date >= dayKey(now));

  const sub = subjects.length ? "What do you want to learn today?" : "Learn anything you're curious about, at your own pace.";

  return (
    <section id="paneHome" role="tabpanel" aria-labelledby="tabHome" className="dash">
      {explore ? (
        <div className="hello">
          <p className="eyebrow">{date.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</p>
          <h1>{greeting(date.getHours())}</h1>
          <p className="note">{sub}</p>
        </div>
      ) : (
        <button type="button" className="card dashadd" disabled={props.adding} onClick={props.onAddHomework}>
          <span className="ring" aria-hidden="true">
            {props.adding ? <span className="spin" /> : (
              <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
            )}
          </span>
          <span className="txt">
            <b>{props.adding ? "Reading…" : "Add homework"}</b>
            <small>A photo, a study book page or text. Solve it, make a conspect or flashcards.</small>
          </span>
          <span className="go" aria-hidden="true">+</span>
        </button>
      )}

      {(!explore || subjects.length > 0) && (
        <div className={"dashkpis" + (explore ? " two" : "")}>
          {!explore && (
            <button type="button" className="card dkpi" onClick={() => props.onTab("tests")}>
              <h2>Upcoming tests</h2><b className="v">{upcoming.length}</b><small className="note d">{upcoming[0] ? `Next: ${upcoming[0].subject} · ${upcoming[0].name}` : "None planned"}</small>
            </button>
          )}
          <button type="button" className="card dkpi" onClick={() => props.onTab("stats")}>
            <h2>Studied this week</h2><b className="v">{dur(week)}</b><small className="note d">Progress</small>
          </button>
          <button type="button" className="card dkpi" onClick={() => props.onTab("cards")}>
            <h2>New flashcards</h2><b className="v">{props.newCards}</b><small className="note d">to practise · Revise</small>
          </button>
        </div>
      )}

      {explore && (
        <>
          {!subjects.length && (
            <div className="card learnbox welcome">
              <h2>Start with a topic</h2>
              <ol className="steps">
                <li><b>Pick something</b> you want to learn: a language, a skill, a hobby, anything.</li>
                <li><b>Ask</b> what you want to know, in your own words.</li>
                <li><b>Learn</b> from a short lesson with practice, then save notes and flashcards.</li>
              </ol>
              <div className="ideas">
                {IDEAS.map((n) => <button key={n} type="button" className="fchip" disabled={!props.notionOk} onClick={() => props.onNew(n)}>{n}</button>)}
              </div>
              <button className="btn" type="button" style={{ alignSelf: "flex-start" }} disabled={!props.notionOk} onClick={() => props.onNew()}>New topic</button>
            </div>
          )}
          <LearnBox subjects={subjects} busy={props.busy} onLearn={props.onLearn} onNew={props.onNew} />
          {subjects.length > 0 && <KeepLearning sessions={sessions} byCode={byCode} last={lastHere} onShowLast={props.onShowLast} onAsk={props.onAsk} />}
        </>
      )}

      {(!explore || subjects.length > 0) && <SubjectTiles explore={explore} subjects={subjects} tasks={tasks} sessions={sessions} now={now} notionOk={props.notionOk} onOpen={props.onOpen} onNew={props.onNew} onAll={() => props.onTab("subjects")} />}

      {explore && subjects.length > 0 && <RecentTheory notes={notes} byCode={byCode} kinds={props.noteKinds} onNotebook={() => props.onTab("notes")} />}
    </section>
  );
}

// Every subject (or topic) as a tile: its homework left, or its study time this week.
function SubjectTiles({ explore, subjects, tasks, sessions, now, notionOk, onOpen, onNew, onAll }: { explore: boolean; subjects: Subject[]; tasks: TaskRow[] | null; sessions: Session[]; now: number; notionOk: boolean; onOpen: (code: SubjectCode) => void; onNew: () => void; onAll: () => void }) {
  const week = sessions.filter((x) => x.start >= weekStart(now));
  return (
    <div className="card">
      <div className="outhead">
        <h2>{explore ? "Your topics" : "Subjects"}</h2>
        <button className="linkbtn" type="button" onClick={onAll}>Open {explore ? "topics" : "subjects"}</button>
      </div>
      <div className="dsubjects">
        {subjects.map((s) => {
          const mine = (tasks || []).filter((t) => t.subject === s.code);
          const done = mine.filter((t) => t.status === "Done").length;
          const wk = week.filter((x) => x.subject === s.code).reduce((t, x) => t + x.ms, 0);
          const line = explore
            ? wk ? `${dur(wk)} this week` : "Not studied this week"
            : !tasks ? "…" : mine.length ? (mine.length - done ? `${mine.length - done} to do` : "All done") : "No homework";
          return (
            <button type="button" className="dsubj" key={s.code} style={{ "--subj": s.color } as React.CSSProperties} onClick={() => onOpen(s.code)}>
              <span className="code">{s.code}</span>
              <span className="name">{s.name}</span>
              {!explore && mine.length > 0 && (
                <span className="prog" role="img" aria-label={`${done} of ${mine.length} done`}><span style={{ width: Math.round((done / mine.length) * 100) + "%" }} /></span>
              )}
              <span className="st">{line}</span>
            </button>
          );
        })}
        <button type="button" className="dsubj add" disabled={!notionOk} onClick={() => onNew()}>
          <span className="plus" aria-hidden="true">+</span>
          <span className="name">New {explore ? "topic" : "subject"}</span>
        </button>
      </div>
    </div>
  );
}

// The newest theory notes: the subject, the topic and the theory itself, never the exercise.
function RecentTheory({ notes, byCode, kinds, onNotebook }: { notes: NoteRow[] | null; byCode: (c: string) => Subject | undefined; kinds: Record<NoteKind, string>; onNotebook: () => void }) {
  const recent = (notes || []).filter((n) => THEORY.includes(n.kind)).sort((a, b) => b.created - a.created).slice(0, 4);
  const ids = recent.map((n) => n.id).join(",");
  const [md, setMd] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!ids) return;
    let gone = false;
    fetch("/api/pages?ids=" + ids, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (!gone && j?.pages) setMd(Object.fromEntries((j.pages as { id: string; md: string }[]).map((p) => [p.id, p.md]))); })
      .catch(() => {});
    return () => { gone = true; };
  }, [ids]);
  return (
    <div className="card">
      <div className="outhead"><h2>Recent theory</h2><button className="linkbtn" type="button" onClick={onNotebook}>Notebook</button></div>
      {recent.length ? (
        <div className="theory">
          {recent.map((n) => (
            <article key={n.id} className="thcard" style={{ "--subj": byCode(n.subject)?.color } as React.CSSProperties}>
              <header><b>{n.subject}</b><span>{theoryName(n.title) || kinds[n.kind]}</span></header>
              <div className="thbody">{n.id in md ? (md[n.id] ? <Prose text={md[n.id].slice(0, 1200)} /> : <p className="note">This note is empty.</p>) : <p className="note">Loading…</p>}</div>
              <small className="note">{kinds[n.kind]} · {shortDate(n.created)}</small>
            </article>
          ))}
        </div>
      ) : (
        <p className="note">{notes ? "No theory saved yet. When you finish a Solve, Opti offers to save its formulas and rules here." : "Reading your Notebook…"}</p>
      )}
    </div>
  );
}

// Explore: what was learned lately, to come back to.
function KeepLearning({ sessions, byCode, last, onShowLast, onAsk }: { sessions: Session[]; byCode: (c: string) => Subject | undefined; last: { title: string; subject: SubjectCode } | null; onShowLast: () => void; onAsk: (code: SubjectCode, ask: string) => void }) {
  const recentAsks = sessions
    .slice()
    .sort((a, b) => b.start - a.start)
    .filter((x, i, all) => x.task && byCode(x.subject) && all.findIndex((y) => y.subject === x.subject && y.task === x.task) === i)
    .slice(0, 5);
  return (
    <div className="card">
      <div className="outhead"><h2>Keep learning</h2></div>
      {last && (
        <button type="button" className="resume" onClick={onShowLast}>
          <span className="swatch" style={{ background: byCode(last.subject)?.color }} />
          <span className="txt"><small>Pick up where you left off</small><b>{last.title}</b></span>
          <span className="go" aria-hidden="true">→</span>
        </button>
      )}
      {recentAsks.length ? (
        <ul className="dlist">
          {recentAsks.map((x) => (
            <li key={x.id}>
              <span className="swatch" style={{ background: byCode(x.subject)?.color }} />
              <span className="txt"><b>{x.task}</b><small>{x.subject} · {ACT_NAME[x.act] === "Solve" ? "Learn" : ACT_NAME[x.act]} · {shortDate(x.start)}</small></span>
              <button className="btn ghost sm" type="button" onClick={() => onAsk(x.subject, x.task)}>Open</button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="note">What you learn shows up here, so you can come back to it. Ask about anything in the box above.</p>
      )}
    </div>
  );
}

// Explore's main action, right on the dashboard: pick a topic, say what to learn.
function LearnBox({ subjects, busy, onLearn, onNew }: { subjects: Subject[]; busy: boolean; onLearn: (code: SubjectCode, ask: string, act: Act) => void; onNew: (name?: string) => void }) {
  const [code, setCode] = useState(subjects[0]?.code || "");
  const [ask, setAsk] = useState("");
  const s = subjects.find((x) => x.code === code) || subjects[0];
  if (!s) return null;
  const go = (act: Act) => { if (ask.trim()) onLearn(s.code, ask.trim(), act); };
  return (
    <form className="card learnbox" onSubmit={(e) => { e.preventDefault(); go("solve"); }}>
      <div className="chiprow" role="group" aria-label="Topic">
        {subjects.map((x) => (
          <button key={x.code} type="button" className="fchip" aria-pressed={x.code === s.code} onClick={() => setCode(x.code)}>
            <span className="swatch" style={{ background: x.color }} />{x.name}
          </button>
        ))}
        <button type="button" className="fchip" onClick={() => onNew()}>+ New topic</button>
      </div>
      <label className="lbl" htmlFor="learnAsk">What do you want to learn about {s.name}?</label>
      <textarea
        id="learnAsk"
        className="field area"
        rows={2}
        placeholder={s.kind === "lang" ? "e.g. How to order food in a restaurant" : s.kind === "calc" ? "e.g. What a for loop is, with examples" : "e.g. How compound interest works"}
        value={ask}
        onChange={(e) => setAsk(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); go("solve"); } }}
      />
      <div className="actions">
        {s.features.includes("solve") && <button className="btn" type="submit" disabled={busy || !ask.trim()}>{featureInfo("solve", "explore").name}</button>}
        {s.features.includes("conspect") && <button className="btn ghost" type="button" disabled={busy || !ask.trim()} onClick={() => go("conspect")}>Conspect</button>}
        {s.features.includes("cards") && <button className="btn ghost" type="button" disabled={busy || !ask.trim()} onClick={() => go("cards")}>Flashcards</button>}
      </div>
    </form>
  );
}
