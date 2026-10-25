"use client";

import { useEffect, useState } from "react";
import { eventsOn, fromKey, lessonSubject, lessonsOn, testsOn } from "@/lib/calendar";
import { ACT_NAME, featureInfo, type Act, type Mode, type Subject, type SubjectCode } from "@/lib/subjects";
import { DAY, dayKey, dur, shortDate, weekStart } from "@/lib/time";
import { span, toMin, type Day } from "@/lib/timetable";
import type { EventRow, NoteKind, NoteRow, Session, TaskRow, TestRow } from "@/lib/types";
import Prose from "./Prose";

export type DashTab = "subjects" | "tests" | "cards" | "stats" | "timetable" | "notes";

// Ideas for a first Explore topic, so the empty page isn't a dead end.
const IDEAS = ["Spanish", "Investing basics", "Python", "Chess openings", "Psychology", "Guitar theory"];

// Notes that hold theory. Solutions, practice tests and flashcards stay in the Notebook.
const THEORY: NoteKind[] = ["formulas", "conspect", "review"];

const greeting = (h: number) => (h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening");
const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;

// "p. 59: 11, 12 · p. 60: 3": a subject's open homework, by textbook page.
function pagesLine(rows: TaskRow[]) {
  const byPage = new Map<string, string[]>();
  for (const t of rows) {
    const key = t.page != null ? `p. ${t.page}` : "";
    byPage.set(key, [...(byPage.get(key) || []), (t.exercise || "").trim() || t.title]);
  }
  return [...byPage].map(([pg, exs]) => (pg ? `${pg}: ` : "") + exs.join(", ")).join(" · ");
}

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
  tt: Day[] | null;
  notes: NoteRow[] | null; // this mode's
  noteKinds: Record<NoteKind, string>;
  last: { title: string; subject: SubjectCode } | null; // the last answer on this device
  busy: boolean;
  dueCards: number;
  onTab: (t: DashTab) => void;
  onCalendar: (day: string) => void; // the Calendar, open on that day
  onTimetable: () => void; // the weekly timetable, to add or change it
  onOpen: (code: SubjectCode) => void;
  onLearn: (code: SubjectCode, ask: string, act: Act) => void;
  onAsk: (code: SubjectCode, ask: string) => void; // opens a topic with the request filled in
  onNew: (name?: string) => void;
  onAddHomework: () => void;
  onShowLast: () => void;
  tests: TestRow[]; // this mode's
  events: EventRow[];
  onOpenTest: (id: string) => void;
}) {
  const { mode, subjects, tasks, sessions, tt, notes } = props;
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

      {explore ? (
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
      ) : (
        <>
          <WeekStrip now={now} subjects={subjects} tests={props.tests} events={props.events} onDay={props.onCalendar} onOpenTest={props.onOpenTest} />
          <div className="dashgrid even">
            <MiniTimetable now={now} tt={tt} events={props.events} subjects={subjects} onCalendar={props.onCalendar} onTimetable={props.onTimetable} />
            <HomeworkSummary subjects={subjects} tasks={tasks} notionOk={props.notionOk} onOpen={props.onOpen} onAdd={props.onAddHomework} />
          </div>
        </>
      )}

      {(!explore || subjects.length > 0) && <RecentTheory notes={notes} byCode={byCode} kinds={props.noteKinds} onNotebook={() => props.onTab("notes")} />}

      {(!explore || subjects.length > 0) && (
        <div className="dashkpis">
          <button type="button" className="card dkpi" onClick={() => props.onTab("stats")}>
            <h2>This week</h2><b className="v">{dur(week)}</b><small className="note d">studied · Progress</small>
          </button>
          <button type="button" className="card dkpi" onClick={() => props.onTab("cards")}>
            <h2>Flashcards</h2><b className="v">{props.dueCards}</b><small className="note d">due now · Revise</small>
          </button>
          {!explore && (
            <button type="button" className="card dkpi" onClick={() => props.onTab("tests")}>
              <h2>Tests</h2><b className="v">{upcoming.length}</b><small className="note d">coming up · Revise</small>
            </button>
          )}
          <button type="button" className="card dkpi" onClick={() => props.onTab("subjects")}>
            <h2>{explore ? "Topics" : "Subjects"}</h2><b className="v">{subjects.length}</b><small className="note d">{explore ? "you're learning" : "this year"}</small>
          </button>
        </div>
      )}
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

// Today's and tomorrow's lessons, from the timetable (a day off shows no lessons).
function MiniTimetable({ now, tt, events, subjects, onCalendar, onTimetable }: { now: number; tt: Day[] | null; events: EventRow[]; subjects: Subject[]; onCalendar: (day: string) => void; onTimetable: () => void }) {
  const today = dayKey(now), tomorrow = dayKey(new Date(now).setHours(12, 0, 0, 0) + DAY);
  const d = new Date(now);
  const nm = d.getHours() * 60 + d.getMinutes();
  if (!tt?.length)
    return (
      <div className="card">
        <div className="outhead"><h2>Lessons</h2></div>
        <div className="empty">
          <p className="note">Add your timetable and Opti shows today&apos;s and tomorrow&apos;s lessons here.</p>
          <button className="btn ghost sm" type="button" onClick={onTimetable}>Add timetable</button>
        </div>
      </div>
    );
  return (
    <div className="card">
      <div className="outhead"><h2>Lessons</h2><button className="linkbtn" type="button" onClick={() => onCalendar(today)}>Calendar</button></div>
      <div className="minitt">
        {[["Today", today], ["Tomorrow", tomorrow]].map(([label, k]) => {
          const ls = lessonsOn(tt, events, k);
          const off = eventsOn(events, k).find((e) => e.kind === "Day off");
          return (
            <div key={k}>
              <h3>{label}</h3>
              {ls.length ? (
                <ul className="lessons">
                  {ls.map((l) => {
                    const s = toMin(l.start), e = toMin(l.end) ?? (s != null ? s + 45 : null);
                    const cur = k === today && s != null && e != null && nm >= s && nm < e;
                    const done = k === today && e != null && nm >= e;
                    return (
                      <li key={l.n} className={cur ? "cur" : done ? "done" : ""}>
                        <span className="t">{span(l) || l.n + "."}</span>
                        <span className="sub"><span className="swatch" style={{ background: lessonSubject(subjects, l)?.color || "var(--line2)" }} />{l.subject}{cur && <span className="nowtag">Now</span>}</span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="note">{off ? `No lessons: ${off.name}.` : "No lessons."}</p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// The homework there is right now: which subjects, how many tasks, and their pages and exercises.
function HomeworkSummary({ subjects, tasks, notionOk, onOpen, onAdd }: { subjects: Subject[]; tasks: TaskRow[] | null; notionOk: boolean; onOpen: (code: SubjectCode) => void; onAdd: () => void }) {
  const rows = subjects
    .map((s) => ({ s, open: (tasks || []).filter((t) => t.subject === s.code && t.status !== "Done").sort((a, b) => (a.page ?? 1e9) - (b.page ?? 1e9) || a.added - b.added) }))
    .filter((r) => r.open.length)
    .sort((a, b) => b.open.length - a.open.length);
  const total = rows.reduce((t, r) => t + r.open.length, 0);
  return (
    <div className="card">
      <div className="outhead"><h2>Homework{total ? ` · ${total}` : ""}</h2><button className="linkbtn" type="button" onClick={onAdd}>Add homework</button></div>
      {!notionOk ? <p className="note">Notion isn&apos;t connected, so homework can&apos;t load.</p>
        : !tasks ? <p className="note">Checking your homework…</p>
        : rows.length ? (
          <ul className="hwlist">
            {rows.map(({ s, open }) => (
              <li key={s.code}>
                <button type="button" className="hwrow" onClick={() => onOpen(s.code)}>
                  <span className="swatch" style={{ background: s.color }} />
                  <span className="txt"><b>{s.code} · {plural(open.length, "task")}</b><small>{pagesLine(open)}</small></span>
                  <span className="go" aria-hidden="true">→</span>
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="note">{tasks.length ? "Everything is done. Add new homework when you get it." : "No homework yet. Take a photo of the exercises and Opti saves them for you."}</p>}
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
