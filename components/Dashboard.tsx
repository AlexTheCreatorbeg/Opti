"use client";

import { useState } from "react";
import { ACT_NAME, featureInfo, ttMatch, type Act, type Mode, type Subject, type SubjectCode } from "@/lib/subjects";
import { JSDAY, dur, shortDate, weekStart } from "@/lib/time";
import { daysToLesson, focusDay, span, toMin, type Day } from "@/lib/timetable";
import { daysUntil, isUpcoming, readiness, testDate, whenText } from "@/lib/tests";
import type { Active, NoteKind, NoteRow, Session, TaskRow, TestRow } from "@/lib/types";
import { Chart } from "./Homework";

export type DashTab = "subjects" | "tests" | "stats" | "timetable" | "notes";

// Ideas for a first Explore topic, so the empty page isn't a dead end.
const IDEAS = ["Spanish", "Investing basics", "Python", "Chess openings", "Psychology", "Guitar theory"];

const greeting = (h: number) => (h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening");
const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;

// The home page: the most useful bits of every tab for the current mode, each
// linking on to its tab. Everything here is read from data Opti already has.
export default function Dashboard(props: {
  mode: Mode;
  subjects: Subject[]; // this mode's
  tasks: TaskRow[] | null; // this mode's; null while Notion loads
  notionOk: boolean;
  sessions: Session[]; // this mode's
  goalMin: number | null;
  tt: Day[] | null;
  notes: NoteRow[] | null; // this mode's
  noteKinds: Record<NoteKind, string>;
  active: Active | null;
  last: { title: string; subject: SubjectCode } | null; // the last answer on this device
  busy: boolean;
  onTab: (t: DashTab) => void;
  onOpen: (code: SubjectCode) => void;
  onStart: (code: SubjectCode, taskId: string) => void;
  onLearn: (code: SubjectCode, ask: string, act: Act) => void;
  onAsk: (code: SubjectCode, ask: string) => void; // opens a topic with the request filled in
  onNew: (name?: string) => void;
  onAddHomework: () => void;
  onShowLast: () => void;
  tests: TestRow[]; // this mode's
  onOpenTest: (id: string) => void;
}) {
  const { mode, subjects, tasks, sessions, tt, notes } = props;
  const explore = mode === "explore";
  const [now] = useState(() => Date.now()); // the pane remounts on every visit, so this stays fresh
  const date = new Date(now);
  const byCode = (c: string) => subjects.find((s) => s.code === c);

  // ---------- numbers ----------
  const wkStart = weekStart(now);
  const week = sessions.filter((x) => x.start >= wkStart);
  const open = (tasks || []).filter((t) => t.status !== "Done");

  // ---------- school: what to do next ----------
  const next = subjects
    .flatMap((s) => {
      const mine = open.filter((t) => t.subject === s.code);
      return mine.length ? [{ s, task: mine[mine.length - 1], left: mine.length, days: daysToLesson(tt, ttMatch(s)) }] : [];
    })
    .sort((a, b) => (a.days ?? 99) - (b.days ?? 99) || b.left - a.left)
    .slice(0, 4);
  const when = (d: number | null) => (d == null ? "Not on your timetable" : d === 1 ? "Lesson tomorrow" : "Lesson on " + JSDAY[(date.getDay() + d) % 7]);

  // ---------- explore: what was learned lately ----------
  const recentAsks = sessions
    .slice()
    .sort((a, b) => b.start - a.start)
    .filter((x, i, all) => x.task && byCode(x.subject) && all.findIndex((y) => y.subject === x.subject && y.task === x.task) === i)
    .slice(0, 5);

  const focus = !explore && tt?.length ? focusDay(tt, date) : null;
  const soonTests = props.tests.filter((t) => isUpcoming(t, now)).slice(0, 3);
  const recentNotes = (notes || []).slice().sort((a, b) => b.created - a.created).slice(0, 5);
  const lastHere = props.last && byCode(props.last.subject) ? props.last : null;

  const sub = explore
    ? subjects.length ? "What do you want to learn today?" : "Learn anything you're curious about, at your own pace."
    : !props.notionOk ? "Notion isn't connected, so homework can't load." : !tasks ? "Checking your homework…" : open.length ? `You have ${plural(open.length, "task")} to do.` : "No homework left. Nice work.";

  return (
    <section id="paneHome" role="tabpanel" aria-labelledby="tabHome" className="dash">
      <div className="hello">
        <p className="eyebrow">{date.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</p>
        <h1>{greeting(date.getHours())}</h1>
        <p className="note">{sub}</p>
      </div>

      {explore && !subjects.length && (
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
      {explore && <LearnBox subjects={subjects} busy={props.busy} onLearn={props.onLearn} onNew={props.onNew} />}

      {(!explore || subjects.length > 0) && <>
      {soonTests.length > 0 && (
        <div className="card">
          <div className="outhead"><h2>Tests coming up</h2><button className="linkbtn" type="button" onClick={() => props.onTab("tests")}>All tests</button></div>
          <ul className="dlist">
            {soonTests.map((t) => {
              const r = readiness(t, tasks, notes, sessions);
              const d = daysUntil(t, now);
              return (
                <li key={t.id} className={d != null && d <= 2 ? "top" : ""}>
                  <span className="swatch" style={{ background: byCode(t.subject)?.color }} />
                  <span className="txt">
                    <b>{t.subject} · {t.name}</b>
                    <small className={d != null && d <= 2 ? "soon" : ""}>{whenText(d)}{t.date ? " · " + testDate(t) : ""} · {r.pct}% ready{r.open.length ? ` · ${plural(r.open.length, "task")} to finish` : ""}</small>
                  </span>
                  <button className={"btn sm" + (d != null && d <= 2 ? "" : " ghost")} type="button" onClick={() => props.onOpenTest(t.id)}>Revise</button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="dashgrid">
        <div className="card">
          <div className="outhead">
            <h2>{explore ? "Keep learning" : "Up next"}</h2>
            {!explore && <button className="linkbtn" type="button" onClick={props.onAddHomework}>Add material</button>}
          </div>
          {lastHere && (
            <button type="button" className="resume" onClick={props.onShowLast}>
              <span className="swatch" style={{ background: byCode(lastHere.subject)?.color }} />
              <span className="txt"><small>Pick up where you left off</small><b>{lastHere.title}</b></span>
              <span className="go" aria-hidden="true">→</span>
            </button>
          )}
          {explore ? (
            recentAsks.length ? (
              <ul className="dlist">
                {recentAsks.map((x) => (
                  <li key={x.id}>
                    <span className="swatch" style={{ background: byCode(x.subject)?.color }} />
                    <span className="txt"><b>{x.task}</b><small>{x.subject} · {ACT_NAME[x.act] === "Solve" ? "Learn" : ACT_NAME[x.act]} · {shortDate(x.start)}</small></span>
                    <button className="btn ghost sm" type="button" onClick={() => props.onAsk(x.subject, x.task)}>Open</button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="note">What you learn shows up here, so you can come back to it. Ask about anything in the box above.</p>
            )
          ) : next.length ? (
            <ul className="dlist">
              {next.map((it, i) => (
                <li key={it.s.code} className={i === 0 ? "top" : ""}>
                  <span className="swatch" style={{ background: it.s.color }} />
                  <span className="txt">
                    <b>{it.s.code} · {it.task.title}</b>
                    <small className={it.days === 1 ? "soon" : ""}>{when(it.days)} · {plural(it.left, "task")} left</small>
                  </span>
                  <button className={"btn sm" + (i === 0 ? "" : " ghost")} type="button" disabled={props.busy} onClick={() => props.onStart(it.s.code, it.task.id)}>Start</button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="empty">
              <p className="note">{tasks && tasks.length ? "Everything is done. Add new homework when you get it." : "No homework yet. Take a photo of the exercises and Opti saves them for you."}</p>
              {props.notionOk && <button className="btn sm" type="button" onClick={props.onAddHomework}>Add material</button>}
            </div>
          )}
        </div>

        {!explore && (
          <div className="card">
            <div className="outhead">
              <h2>{focus ? focus.label : "Timetable"}</h2>
              <button className="linkbtn" type="button" onClick={() => props.onTab("timetable")}>{tt?.length ? "Whole week" : "Set up"}</button>
            </div>
            {focus ? (
              <ul className="lessons">
                {focus.d.lessons.map((l) => {
                  const s = toMin(l.start), e = toMin(l.end) ?? (s != null ? s + 45 : null);
                  const cur = focus.isToday && s != null && e != null && focus.nm >= s && focus.nm < e;
                  const done = focus.isToday && e != null && focus.nm >= e;
                  return (
                    <li key={l.n} className={cur ? "cur" : done ? "done" : ""}>
                      <span className="t">{span(l) || l.n + "."}</span>
                      <span className="sub">{l.subject}{cur && <span className="nowtag">Now</span>}</span>
                      {l.room && <span className="rm">{l.room}</span>}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="empty">
                <p className="note">Add a photo of your timetable and Opti shows today&apos;s lessons here, and knows which homework is due first.</p>
                <button className="btn ghost sm" type="button" onClick={() => props.onTab("timetable")}>Add timetable</button>
              </div>
            )}
          </div>
        )}

        {explore && (
          <div className="card">
            <div className="outhead"><h2>This week</h2><button className="linkbtn" type="button" onClick={() => props.onTab("stats")}>Progress</button></div>
            <Chart sessions={sessions} now={now} subjects={subjects} days={7} />
          </div>
        )}
      </div>

      <div className="card">
        <div className="outhead">
          <h2>{explore ? "Your topics" : "Subjects"}</h2>
          <button className="linkbtn" type="button" onClick={() => props.onTab("subjects")}>Open {explore ? "topics" : "subjects"}</button>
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
              <button type="button" className="dsubj" key={s.code} style={{ "--subj": s.color } as React.CSSProperties} onClick={() => props.onOpen(s.code)}>
                <span className="code">{s.code}</span>
                <span className="name">{s.name}</span>
                {!explore && mine.length > 0 && (
                  <span className="prog" role="img" aria-label={`${done} of ${mine.length} done`}><span style={{ width: Math.round((done / mine.length) * 100) + "%" }} /></span>
                )}
                <span className="st">{line}</span>
              </button>
            );
          })}
          <button type="button" className="dsubj add" disabled={!props.notionOk} onClick={() => props.onNew()}>
            <span className="plus" aria-hidden="true">+</span>
            <span className="name">New {explore ? "topic" : "subject"}</span>
          </button>
        </div>
      </div>

      <div className="dashgrid">
        {!explore && (
          <div className="card">
            <div className="outhead"><h2>Last 7 days</h2><button className="linkbtn" type="button" onClick={() => props.onTab("stats")}>Progress</button></div>
            {sessions.length ? <Chart sessions={sessions} now={now} subjects={subjects} days={7} /> : <p className="note">Your study time shows up here once you time a task and press Finished.</p>}
          </div>
        )}
        <div className="card" style={explore ? { gridColumn: "1 / -1" } : undefined}>
          <div className="outhead"><h2>Recent notes</h2><button className="linkbtn" type="button" onClick={() => props.onTab("notes")}>Notebook</button></div>
          {recentNotes.length ? (
            <ul className="dlist">
              {recentNotes.map((n) => (
                <li key={n.id}>
                  <span className="swatch" style={{ background: byCode(n.subject)?.color }} />
                  <span className="txt"><b>{n.title}</b><small>{n.subject} · {props.noteKinds[n.kind]} · {shortDate(n.created)}</small></span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="note">{notes ? "Nothing saved yet. Opti offers to save formulas, conspects and flashcards here." : "Reading your Notebook…"}</p>
          )}
        </div>
      </div>
      </>}
    </section>
  );
}

// Explore's main action, right on the home page: pick a topic, say what to learn.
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
