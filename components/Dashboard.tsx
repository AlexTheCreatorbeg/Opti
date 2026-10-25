"use client";

import { useEffect, useState } from "react";
import { eventsOn, fromKey, testsOn } from "@/lib/calendar";
import { ACT_NAME, featureInfo, type Act, type Mode, type Subject, type SubjectCode } from "@/lib/subjects";
import { DAY, dayKey, dur, shortDate, weekStart } from "@/lib/time";
import type { EventRow, NoteKind, NoteRow, Session, TaskRow, TestRow } from "@/lib/types";
import Prose from "./Prose";

export type DashTab = "subjects" | "tests" | "cards" | "stats" | "timetable" | "notes";

// Ideas for a first Explore topic, so the empty page isn't a dead end.
const IDEAS = ["Spanish", "Investing basics", "Python", "Chess openings", "Psychology", "Guitar theory"];

// Notes that hold theory. Solutions, practice tests and flashcards stay in the Notebook.
const THEORY: NoteKind[] = ["theory", "formulas", "conspect", "review"];

const greeting = (h: number) => (h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening");
const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;

// A note's name without the textbook page and exercise it came from: "59 psl., 11 · Vieta's formulas" -> "Vieta's formulas".
const theoryName = (title: string) => title.split(" · ").filter((p) => !/\b(psl|p)\.|^\d+(\s*,\s*\d+)*$/i.test(p.trim())).join(" · ").trim();

// The dashboard: a short look at every tab for the current mode, each part linking on to its tab.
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
  onCalendar: (day: string) => void; // the Calendar, open on that day
  onOpen: (code: SubjectCode) => void;
  onLearn: (code: SubjectCode, ask: string, act: Act) => void;
  onAsk: (code: SubjectCode, ask: string) => void; // opens a topic with the request filled in
  onNew: (name?: string) => void;
  onShowLast: () => void;
  tests: TestRow[]; // this mode's
  events: EventRow[];
  onOpenTest: (id: string) => void;
}) {
  const { mode, subjects, tasks, sessions, notes } = props;
  const explore = mode === "explore";
  const [now] = useState(() => Date.now()); // the pane remounts on every visit, so this stays fresh
  const date = new Date(now);
  const byCode = (c: string) => subjects.find((s) => s.code === c);
  const lastHere = props.last && byCode(props.last.subject) ? props.last : null;

  const open = (tasks || []).filter((t) => t.status !== "Done");
  const week = sessions.filter((x) => x.start >= weekStart(now)).reduce((t, x) => t + x.ms, 0);
  const upcoming = props.tests.filter((t) => t.status !== "Done" && t.date && t.date >= dayKey(now));
  const soonTests = upcoming.filter((t) => t.date! <= dayKey(now + 6 * DAY));

  const sub = explore
    ? subjects.length ? "What do you want to learn today?" : "Learn anything you're curious about, at your own pace."
    : !props.notionOk ? "Notion isn't connected, so homework can't load." : !tasks ? "Checking your homework…"
    : [open.length ? `${plural(open.length, "task")} to do` : "No homework left", soonTests.length ? `${plural(soonTests.length, "test")} this week` : ""].filter(Boolean).join(" · ") + ".";

  return (
    <section id="paneHome" role="tabpanel" aria-labelledby="tabHome" className="dash">
      <div className="hello">
        <p className="eyebrow">{date.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</p>
        <h1>{greeting(date.getHours())}</h1>
        <p className="note">{sub}</p>
      </div>

      {!explore && <WeekStrip now={now} subjects={subjects} tests={props.tests} events={props.events} onDay={props.onCalendar} onOpenTest={props.onOpenTest} />}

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

      {(!explore || subjects.length > 0) && <RecentTheory notes={notes} byCode={byCode} kinds={props.noteKinds} onNotebook={() => props.onTab("notes")} />}
    </section>
  );
}

// This week at a glance, from today: every day with its tests and events. A day opens the Calendar there.
function WeekStrip({ now, subjects, tests, events, onDay, onOpenTest }: { now: number; subjects: Subject[]; tests: TestRow[]; events: EventRow[]; onDay: (day: string) => void; onOpenTest: (id: string) => void }) {
  const noon = new Date(now).setHours(12, 0, 0, 0);
  const days = Array.from({ length: 7 }, (_, i) => dayKey(noon + i * DAY)); // noon steps survive a clock change
  const color = (c: string) => subjects.find((s) => s.code === c)?.color;
  return (
    <div className="card">
      <div className="outhead"><h2>This week</h2><button className="linkbtn" type="button" onClick={() => onDay(days[0])}>Calendar</button></div>
      <div className="wkstrip">
        {days.map((k, i) => {
          const ts = testsOn(tests, k).filter((t) => t.status !== "Done");
          const es = eventsOn(events, k);
          const d = fromKey(k);
          return (
            <div key={k} className={"wkday" + (i === 0 ? " today" : "") + (es.some((e) => e.kind === "Day off") ? " off" : "")}>
              <button type="button" className="wkhead" aria-label={`Open ${d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })} in the Calendar`} onClick={() => onDay(k)}>
                <small>{i === 0 ? "Today" : d.toLocaleDateString(undefined, { weekday: "short" })}</small>
                <b>{d.getDate()}</b>
              </button>
              {ts.map((t) => (
                <button key={t.id} type="button" className="wktest" style={{ "--subj": color(t.subject) } as React.CSSProperties} title={`${t.subject} · ${t.name}`} onClick={() => onOpenTest(t.id)}>
                  <b>{t.subject}</b> {t.name}
                </button>
              ))}
              {es.map((e) => <span key={e.id} className="wkev" title={`${e.kind}: ${e.name}`}>{e.name}</span>)}
            </div>
          );
        })}
      </div>
      {!days.some((k) => testsOn(tests, k).some((t) => t.status !== "Done")) && <p className="note">No tests in the next seven days.</p>}
    </div>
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
