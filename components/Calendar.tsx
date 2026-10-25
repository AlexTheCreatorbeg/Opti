"use client";

import { useState } from "react";
import { getJson, postJson } from "@/lib/client";
import { eventsOn, fromKey, lessonSubject, lessonsOn, slotsOf, longDate, monthGrid, monthName, startWeek, testsOn, weekGrid, weekName } from "@/lib/calendar";
import { findSubject, type Subject, type SubjectCode } from "@/lib/subjects";
import { daysUntil, whenText } from "@/lib/tests";
import { dayKey } from "@/lib/time";
import { isMath, span, type Day } from "@/lib/timetable";
import { EVENT_KINDS, type EventKind, type EventRow, type TestRow } from "@/lib/types";
import { useArmed } from "./useArmed";

// The Calendar tab: every day's lessons from the timetable, with the tests and school
// events marked on it. A test added here is a normal row of the Tests database, so the Revise
// tab can get the student ready for it; events go to the Events database.

type Kind = "Test" | EventKind;
const KINDS: Kind[] = ["Test", ...EVENT_KINDS];
const KIND_HINT: Record<Kind, string> = {
  Test: "Shows on the Revise tab too, where you pick its topics and get ready for it.",
  Event: "Anything on at school: a concert, a meeting, a sports day.",
  Trip: "A school trip or excursion.",
  Deadline: "Something to hand in: a project, an essay, a form.",
  "Day off": "No lessons that day: holidays, a teacher training day.",
};
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

interface Props {
  tt: Day[] | null;
  subjects: Subject[]; // School subjects
  tests: TestRow[] | null;
  events: EventRow[] | null;
  err: string;
  notionOk: boolean;
  onTests: (f: (cur: TestRow[]) => TestRow[]) => void;
  onEvents: (f: (cur: EventRow[]) => EventRow[]) => void;
  onOpenTest: (id: string) => void;
  onTimetable: () => void; // shows the weekly timetable, where it can be changed
  start?: string | null; // the day to open on (YYYY-MM-DD); today when unset
}

export default function Calendar(p: Props) {
  const [today] = useState(() => dayKey(Date.now())); // the pane remounts on every visit, so this stays fresh
  const [sel, setSel] = useState(() => p.start || startWeek(today)); // on a weekend, Monday is the next day with lessons
  const [mode, setMode] = useState<"week" | "month">("week");
  const [view, setView] = useState(() => { const d = fromKey(p.start || today); return { y: d.getFullYear(), m: d.getMonth() }; });
  const [wk, setWk] = useState(() => p.start || startWeek(today)); // any day of the week shown in Week
  const [form, setForm] = useState<{ kind: Kind; event: EventRow | null } | null>(null);

  const tests = (p.tests || []).filter((t) => t.date && findSubject(p.subjects, t.subject));
  const events = p.events || [];
  const week = mode === "week";
  const grid = week ? weekGrid(wk) : monthGrid(view.y, view.m);
  const inMonth = (k: string) => week || fromKey(k).getMonth() === view.m;
  const title = week ? weekName(grid) : monthName(view.y, view.m);
  // In Week, every day gets as many chip rows as the busiest one, so lesson periods line up across the week.
  const chipRows = week ? Math.max(0, ...grid.map((k) => testsOn(tests, k).length + eventsOn(events, k).length)) : 0;

  const move = (step: number) => {
    if (!week) return setView((v) => { const d = new Date(v.y, v.m + step, 1); return { y: d.getFullYear(), m: d.getMonth() }; });
    const d = fromKey(wk);
    d.setDate(d.getDate() + 7 * step);
    setWk(dayKey(d.getTime()));
  };
  const pick = (k: string) => {
    setSel(k);
    setForm(null);
    setWk(k);
    const d = fromKey(k);
    if (d.getMonth() !== view.m || d.getFullYear() !== view.y) setView({ y: d.getFullYear(), m: d.getMonth() });
  };
  // Switching keeps the picked day in view.
  const switchTo = (m: "week" | "month") => {
    setMode(m);
    pick(sel);
  };
  const goToday = () => pick(today);

  // Arrow keys move the picked day, like any date grid.
  function onGridKey(e: React.KeyboardEvent) {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (!step) return;
    e.preventDefault();
    const d = fromKey(sel);
    d.setDate(d.getDate() + step);
    const k = dayKey(d.getTime());
    pick(k);
    requestAnimationFrame(() => document.getElementById("cal-" + k)?.focus());
  }

  const upcoming = [
    ...tests.filter((t) => t.status !== "Done" && t.date! >= today).map((t) => ({ key: t.id, date: t.date!, test: t, event: null as EventRow | null })),
    ...events.filter((e) => (e.end || e.date) >= today).map((e) => ({ key: e.id, date: e.date, test: null as TestRow | null, event: e })),
  ].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 6);

  return (
    <section className="card" id="paneTimetable" role="tabpanel" aria-labelledby="tabTimetable">
      <div className="outhead">
        <div>
          <h1>Calendar</h1>
          <p className="note">Your lessons every day, with tests and school events. Pick a day to add something.</p>
        </div>
        <div className="calnav">
          <div className="seg" role="group" aria-label="Show">
            <button type="button" aria-pressed={week} onClick={() => switchTo("week")}>Week</button>
            <button type="button" aria-pressed={!week} onClick={() => switchTo("month")}>Month</button>
          </div>
          <button className="btn ghost sm" type="button" aria-label={week ? "Previous week" : "Previous month"} onClick={() => move(-1)}>‹</button>
          <b aria-live="polite">{title}</b>
          <button className="btn ghost sm" type="button" aria-label={week ? "Next week" : "Next month"} onClick={() => move(1)}>›</button>
          <button className="btn ghost sm" type="button" onClick={goToday}>Today</button>
          <button className="btn ghost sm" type="button" onClick={p.onTimetable}>Timetable</button>
        </div>
      </div>

      {p.err && <div className="msg bad" role="alert">{p.err}</div>}
      {!p.tt?.length && <p className="note">Add your timetable with the Timetable button and every school day shows its lessons.</p>}

      <div className={"calgrid" + (week ? " wk" : "")} role="grid" aria-label={title} onKeyDown={onGridKey}>
        {!week && WEEKDAYS.map((w) => <span key={w} className="calwd" role="columnheader">{w}</span>)}
        {grid.map((k) => {
          const ts = testsOn(tests, k);
          const es = eventsOn(events, k);
          const ls = lessonsOn(p.tt, events, k);
          const off = es.some((e) => e.kind === "Day off");
          const cls = "calday" + (inMonth(k) ? "" : " out") + (k === today ? " today" : "") + (k < today ? " past" : "") + (off ? " off" : "");
          const label = [longDate(k), ts.length ? `${ts.length} ${ts.length === 1 ? "test" : "tests"}` : "", es.map((e) => e.name).join(", "), ls.length ? `${ls.length} lessons` : ""].filter(Boolean).join(", ");
          return (
            <button key={k} id={"cal-" + k} type="button" role="gridcell" className={cls} aria-selected={k === sel} aria-label={label} tabIndex={k === sel ? 0 : -1} onClick={() => pick(k)}>
              {week ? <span className="num"><small>{WEEKDAYS[(fromKey(k).getDay() + 6) % 7]}</small> {fromKey(k).getDate()}</span> : <span className="num">{fromKey(k).getDate()}</span>}
              {ts.map((t) => (
                <span key={t.id} className={"calchip test" + (t.status === "Done" ? " done" : "")} style={{ "--subj": findSubject(p.subjects, t.subject)?.color } as React.CSSProperties}>
                  <i>{t.subject}</i> {t.name}
                </span>
              ))}
              {es.map((e) => <span key={e.id} className={"calchip ev k-" + e.kind.replace(" ", "")}>{e.name}</span>)}
              {Array.from({ length: chipRows - ts.length - es.length }, (_, i) => <span key={"pad" + i} className="calchip pad" aria-hidden="true" />)}
              {week && ls.length > 0 && (
                <span className="calles" aria-hidden="true">
                  {slotsOf(ls).map((x) => {
                    if (x.kind !== "lesson") return <span key={x.n} className={"slot " + x.kind}>{x.kind === "free" ? "Free" : ""}</span>;
                    const s = lessonSubject(p.subjects, x.lesson);
                    return (
                      <span key={x.n} className="slot lesson" style={{ "--subj": s?.color || "var(--muted)", "--span": x.span } as React.CSSProperties}>
                        <b>{x.lesson.subject}</b>
                        <small>{[x.lesson.start, x.span > 1 ? `${x.span} lessons` : ""].filter(Boolean).join(" · ")}</small>
                      </span>
                    );
                  })}
                </span>
              )}
              {week && !ls.length && <span className="calnone">{off ? "Day off" : ""}</span>}
              {!week && ls.length > 0 && (
                <span className="callessons" aria-hidden="true">
                  <small>{ls.length} lessons</small>
                  <span className="bar">
                    {slotsOf(ls).map((x) => (
                      <i key={x.n} className={x.kind} style={{ flexGrow: x.span, background: x.kind === "lesson" ? lessonSubject(p.subjects, x.lesson)?.color || "var(--muted)" : undefined }} />
                    ))}
                  </span>
                </span>
              )}
            </button>
          );
        })}
      </div>

      <DayPanel {...p} k={sel} tests={tests} events={events} form={form} setForm={setForm} />

      {upcoming.length > 0 && (
        <div className="calsoon">
          <h2>Coming up</h2>
          <ul className="dlist">
            {upcoming.map((x) => (
              <li key={x.key}>
                <span className="swatch" style={{ background: x.test ? findSubject(p.subjects, x.test.subject)?.color : "var(--accent-2)" }} />
                <span className="txt">
                  <b>{x.test ? `Test · ${x.test.subject} · ${x.test.name}` : `${x.event!.kind} · ${x.event!.name}`}</b>
                  <small className={(daysUntil({ date: x.date }, fromKey(today).getTime()) ?? 9) <= 2 ? "soon" : ""}>{whenText(daysUntil({ date: x.date }, fromKey(today).getTime()))} · {longDate(x.date)}{x.event?.end ? ` to ${longDate(x.event.end)}` : ""}</small>
                </span>
                <button className="btn ghost sm" type="button" onClick={() => pick(x.date)}>Show</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

// ---------- the picked day ----------

function DayPanel(p: Props & { k: string; tests: TestRow[]; events: EventRow[]; form: { kind: Kind; event: EventRow | null } | null; setForm: (f: { kind: Kind; event: EventRow | null } | null) => void }) {
  const { k } = p;
  const ts = testsOn(p.tests, k);
  const es = eventsOn(p.events, k);
  const ls = lessonsOn(p.tt, p.events, k);
  const off = es.some((e) => e.kind === "Day off");
  const canAdd = p.notionOk;

  return (
    <div className="calpanel">
      <div className="outhead">
        <h2>{longDate(k)}</h2>
        {canAdd && !p.form && (
          <div className="actions">
            <button className="btn sm" type="button" disabled={!p.subjects.length} onClick={() => p.setForm({ kind: "Test", event: null })}>Add test</button>
            <button className="btn ghost sm" type="button" onClick={() => p.setForm({ kind: "Event", event: null })}>Add event</button>
          </div>
        )}
      </div>
      {!canAdd && <p className="note">Tests and events are saved in Notion. Connect Notion to add them.</p>}

      {p.form && <EventForm key={(p.form.event?.id || "new") + k} {...p} kind={p.form.kind} event={p.form.event} onDone={() => p.setForm(null)} />}

      {ts.length > 0 && (
        <ul className="dlist">
          {ts.map((t) => (
            <li key={t.id} className="top">
              <span className="swatch" style={{ background: findSubject(p.subjects, t.subject)?.color }} />
              <span className="txt">
                <b>Test · {t.subject} · {t.name}</b>
                <small>{t.status === "Done" ? "Done" + (t.grade ? ` · grade ${t.grade}` : "") : t.topics.length ? `${t.topics.length} ${t.topics.length === 1 ? "topic" : "topics"}` : t.taskIds.length ? `${t.taskIds.length} ${t.taskIds.length === 1 ? "task" : "tasks"}` : "No topics yet: open it to pick them"}</small>
              </span>
              <button className="btn ghost sm" type="button" onClick={() => p.onOpenTest(t.id)}>Open</button>
            </li>
          ))}
        </ul>
      )}

      {es.length > 0 && (
        <ul className="dlist">
          {es.map((e) => (
            <li key={e.id}>
              <span className={"calkind k-" + e.kind.replace(" ", "")}>{e.kind}</span>
              <span className="txt">
                <b>{e.name}{e.subject ? ` · ${e.subject}` : ""}</b>
                {(e.end || e.note) && <small>{[e.end ? `${longDate(e.date)} to ${longDate(e.end)}` : "", e.note].filter(Boolean).join(" · ")}</small>}
              </span>
              {canAdd && <button className="btn ghost sm" type="button" onClick={() => p.setForm({ kind: e.kind, event: e })}>Edit</button>}
            </li>
          ))}
        </ul>
      )}

      {ls.length > 0 ? (
        <ul className="lessons">
          {slotsOf(ls).filter((x) => x.kind !== "empty").flatMap((x) => {
            if (x.kind === "free") return [<li key={x.n} className="freep"><span className="t">{"#" + x.n}</span><span className="sub">Free period</span></li>];
            return ls.filter((l) => l.n >= x.n && l.n < x.n + x.span).map((l) => {
              const s = lessonSubject(p.subjects, l);
              return (
                <li key={l.n}>
                  <span className="t">{span(l) || "#" + l.n}</span>
                  <span className={"sub" + (isMath(l.subject) ? " math" : "")}>
                    <span className="swatch" style={{ background: s?.color || "var(--muted)", display: "inline-block", marginRight: 8 }} />
                    {l.subject}
                  </span>
                  <span className="rm">{l.room || ""}</span>
                </li>
              );
            });
          })}
        </ul>
      ) : (
        <p className="note">{off ? "No lessons: day off." : p.tt?.length ? "No lessons this day." : "No timetable yet."}</p>
      )}
    </div>
  );
}

// ---------- adding or changing a test or an event ----------

function EventForm(p: Props & { k: string; kind: Kind; event: EventRow | null; onDone: () => void }) {
  const ev = p.event;
  // The subjects with a lesson that day come first, so a test is quick to add.
  const dayCodes = lessonsOn(p.tt, p.events || [], p.k).map((l) => lessonSubject(p.subjects, l)?.code).filter((c): c is string => !!c);
  const [kind, setKind] = useState<Kind>(p.kind);
  const [name, setName] = useState(ev?.name || "");
  const [subject, setSubject] = useState<SubjectCode>(ev ? ev.subject : p.kind === "Test" ? dayCodes[0] || p.subjects[0]?.code || "" : "");
  const [date, setDate] = useState(ev?.date || p.k);
  const [end, setEnd] = useState(ev?.end || "");
  const [note, setNote] = useState(ev?.note || "");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [delArmed, armDel] = useArmed();
  const isTest = kind === "Test";
  const ordered = [...p.subjects].sort((a, b) => +dayCodes.includes(b.code) - +dayCodes.includes(a.code));

  async function save() {
    if (saving) return;
    if (!name.trim()) return setErr(isTest ? "Give the test a name, e.g. Kontrolinis: funkcijos." : "Give it a name.");
    if (!date) return setErr("Pick a date.");
    if (isTest && !subject) return setErr("Pick the subject of the test.");
    if (!isTest && end && end < date) return setErr("The last day is before the first one.");
    setSaving(true);
    setErr("");
    try {
      if (isTest) {
        const j = await postJson("/api/tests", { subject, name: name.trim(), date });
        const t = j.test as TestRow;
        p.onTests((cur) => cur.concat(t));
      } else {
        const body = { kind, name: name.trim(), date, end: end && end > date ? end : null, subject, note: note.trim() };
        const j = ev ? await postJson("/api/events/" + ev.id, body, "PATCH") : await postJson("/api/events", body);
        const e = j.event as EventRow;
        p.onEvents((cur) => (ev ? cur.map((x) => (x.id === e.id ? e : x)) : cur.concat(e)).sort((a, b) => a.date.localeCompare(b.date)));
      }
      p.onDone();
    } catch (e) {
      setErr((e as Error).message || "Saving failed. Try again.");
      setSaving(false);
    }
  }

  async function del() {
    if (!ev) return;
    if (!delArmed) return armDel();
    setSaving(true);
    try {
      await getJson("/api/events/" + ev.id, { method: "DELETE" });
      p.onEvents((cur) => cur.filter((x) => x.id !== ev.id));
      p.onDone();
    } catch (e) {
      setErr((e as Error).message || "Deleting failed. Try again.");
      setSaving(false);
    }
  }

  return (
    <div className="calform">
      <div className="chiprow" role="group" aria-label="What it is">
        {KINDS.filter((x) => !ev || x !== "Test").map((x) => (
          <button key={x} type="button" className="fchip" aria-pressed={x === kind} onClick={() => { setKind(x); setErr(""); if (x === "Test" && !subject) setSubject(dayCodes[0] || p.subjects[0]?.code || ""); }}>{x}</button>
        ))}
      </div>
      <p className="note">{KIND_HINT[kind]}</p>
      <div className="sedrow">
        <div className="sedfield" style={{ flex: "2 1 240px" }}>
          <label className="lbl" htmlFor="calName">Name</label>
          <input className="field" id="calName" autoComplete="off" maxLength={120} placeholder={isTest ? "e.g. Kontrolinis: funkcijos" : kind === "Day off" ? "e.g. Autumn holidays" : kind === "Trip" ? "e.g. Trip to Trakai" : "e.g. School concert"} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="sedfield" style={{ flex: "1 1 180px" }}>
          <label className="lbl" htmlFor="calSubj">Subject{isTest ? "" : " (optional)"}</label>
          <select className="field" id="calSubj" value={subject} onChange={(e) => setSubject(e.target.value)}>
            {!isTest && <option value="">None</option>}
            {ordered.map((s) => <option key={s.code} value={s.code}>{s.name}{dayCodes.includes(s.code) ? " (lesson this day)" : ""}</option>)}
          </select>
        </div>
      </div>
      <div className="sedrow">
        <div className="sedfield" style={{ flex: "1 1 160px" }}>
          <label className="lbl" htmlFor="calDate">{isTest ? "Date" : "First day"}</label>
          <input className="field" id="calDate" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        {!isTest && (
          <div className="sedfield" style={{ flex: "1 1 160px" }}>
            <label className="lbl" htmlFor="calEnd">Last day (optional)</label>
            <input className="field" id="calEnd" type="date" min={date} value={end} onChange={(e) => setEnd(e.target.value)} />
          </div>
        )}
      </div>
      {!isTest && (
        <div className="sedfield">
          <label className="lbl" htmlFor="calNote">Note (optional)</label>
          <input className="field" id="calNote" autoComplete="off" maxLength={500} placeholder="e.g. Bring a packed lunch" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      )}
      {err && <div className="msg bad" role="alert">{err}</div>}
      <div className="actions">
        <button className="btn sm" type="button" disabled={saving} onClick={save}>{saving ? "Saving…" : ev ? "Save" : isTest ? "Add test" : "Add"}</button>
        <button className="btn ghost sm" type="button" disabled={saving} onClick={p.onDone}>Cancel</button>
        {ev && <button className="linkbtn danger" type="button" disabled={saving} onClick={del}>{delArmed ? "Tap again to delete" : "Delete"}</button>}
      </div>
    </div>
  );
}
