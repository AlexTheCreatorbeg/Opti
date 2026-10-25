"use client";

import { useEffect, useRef, useState } from "react";
import { JSDAY, WEEK } from "@/lib/time";
import { cleanTT, focusDay, isMath, span, toMin, type Day, type Lesson } from "@/lib/timetable";

function WeekTable({ days, todayName }: { days: Day[]; todayName: string }) {
  const max = Math.max(...days.map((d) => Math.max(...d.lessons.map((l) => l.n))));
  const rows = Array.from({ length: max }, (_, i) => i + 1);
  return (
    <div className="tablewrap">
      <table className="week">
        <thead>
          <tr>
            <th scope="col">#</th>
            {days.map((d) => (
              <th scope="col" key={d.day} className={d.day === todayName ? "today" : undefined}>{d.day}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((i) => (
            <tr key={i}>
              <td className="n">{i}</td>
              {days.map((d) => {
                const l = d.lessons.find((x) => x.n === i);
                const cls = (d.day === todayName ? "today " : "") + "c" + (l && isMath(l.subject) ? " math" : "");
                return (
                  <td className={cls} key={d.day}>
                    {l && (
                      <>
                        <b>{l.subject}</b>
                        <span>{[span(l), l.room].filter(Boolean).join(" · ")}</span>
                      </>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function fileToBase64(f: File) {
  const buf = new Uint8Array(await f.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
}

// One lesson row while editing: times and room as typed, checked on save.
interface Row { key: number; start: string; end: string; subject: string; room: string }
let rowKey = 0;
const toRows = (d: Day | undefined): Row[] => (d?.lessons || []).map((l) => ({ key: ++rowKey, start: l.start || "", end: l.end || "", subject: l.subject, room: l.room || "" }));

// The whole week by hand: each day's lessons in order, Monday to Friday plus any weekend day in use.
function TimetableEditor({ tt, onSave, onCancel }: { tt: Day[] | null; onSave: (days: Day[]) => void; onCancel: () => void }) {
  const [week, setWeek] = useState<Record<string, Row[]>>(() => Object.fromEntries(WEEK.map((w) => [w, toRows(tt?.find((d) => d.day === w))])));
  const [weekend, setWeekend] = useState(() => !!tt?.some((d) => d.day === "Saturday" || d.day === "Sunday"));
  const [err, setErr] = useState("");
  const shown = WEEK.filter((w, i) => i < 5 || weekend);
  const setDay = (w: string, f: (rows: Row[]) => Row[]) => setWeek((cur) => ({ ...cur, [w]: f(cur[w]) }));
  const edit = (w: string, key: number, patch: Partial<Row>) => setDay(w, (rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const add = (w: string) => setDay(w, (rows) => {
    // A new lesson starts where the last one ended.
    const last = rows[rows.length - 1];
    return rows.concat({ key: ++rowKey, start: last?.end || "", end: "", subject: "", room: "" });
  });
  const moveRow = (w: string, i: number, step: number) => setDay(w, (rows) => {
    const j = i + step;
    if (j < 0 || j >= rows.length) return rows;
    const next = rows.slice();
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  });

  function save() {
    const bad = shown.flatMap((w) => week[w].filter((r) => r.subject.trim() && ((r.start && toMin(r.start) == null) || (r.end && toMin(r.end) == null))).map(() => w));
    if (bad.length) return setErr(`Write times like 08:00 (check ${bad[0]}).`);
    const days = cleanTT({
      days: shown.map((w) => ({ day: w, lessons: week[w].filter((r) => r.subject.trim()).map((r, i) => ({ n: i + 1, start: r.start, end: r.end, subject: r.subject.trim(), room: r.room.trim() })) })),
    });
    onSave(days);
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <p className="note">Each day&apos;s lessons in order. Leave the times empty if you don&apos;t know them. A lesson with no subject is left out.</p>
      {shown.map((w) => (
        <div key={w} className="ttedday">
          <h2>{w}</h2>
          {week[w].map((r, i) => (
            <div key={r.key} className="ttedrow">
              <span className="n">{i + 1}</span>
              <input className="field" aria-label={`${w} lesson ${i + 1} start`} placeholder="08:00" inputMode="numeric" maxLength={5} value={r.start} onChange={(e) => edit(w, r.key, { start: e.target.value })} />
              <input className="field" aria-label={`${w} lesson ${i + 1} end`} placeholder="08:45" inputMode="numeric" maxLength={5} value={r.end} onChange={(e) => edit(w, r.key, { end: e.target.value })} />
              <input className="field subj" aria-label={`${w} lesson ${i + 1} subject`} placeholder="Subject" maxLength={60} value={r.subject} onChange={(e) => edit(w, r.key, { subject: e.target.value })} />
              <input className="field" aria-label={`${w} lesson ${i + 1} room`} placeholder="Room" maxLength={20} value={r.room} onChange={(e) => edit(w, r.key, { room: e.target.value })} />
              <span className="ttedbtns">
                <button className="linkbtn" type="button" aria-label="Move up" disabled={i === 0} onClick={() => moveRow(w, i, -1)}>↑</button>
                <button className="linkbtn" type="button" aria-label="Move down" disabled={i === week[w].length - 1} onClick={() => moveRow(w, i, 1)}>↓</button>
                <button className="linkbtn danger" type="button" aria-label={`Remove ${w} lesson ${i + 1}`} onClick={() => setDay(w, (rows) => rows.filter((x) => x.key !== r.key))}>✕</button>
              </span>
            </div>
          ))}
          <button className="btn ghost sm" type="button" style={{ alignSelf: "flex-start" }} onClick={() => add(w)}>Add lesson</button>
        </div>
      ))}
      <label className="note" style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <input type="checkbox" checked={weekend} onChange={(e) => setWeekend(e.target.checked)} /> Lessons on Saturday or Sunday too
      </label>
      {err && <div className="msg bad" role="alert">{err}</div>}
      <div className="actions">
        <button className="btn sm" type="button" onClick={save}>Save timetable</button>
        <button className="btn ghost sm" type="button" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

// `embedded`: shown inside Settings rather than as its own tab. `onBack`: opened from the Calendar.
export default function Timetable({ tt, onSave, embedded = false, onBack }: { tt: Day[] | null; onSave: (days: Day[]) => void; embedded?: boolean; onBack?: () => void }) {
  const [, tick] = useState(0);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  // Re-render every minute so "Now" and finished lessons stay current.
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 60000);
    return () => clearInterval(t);
  }, []);

  async function importPhoto(f: File) {
    setErr("");
    if (!/^image\/(jpeg|png|gif|webp)$/.test(f.type)) return setErr("Use a JPG, PNG, GIF or WebP photo.");
    if (f.size > 5 * 1024 * 1024) return setErr("That photo is over 5 MB. Take a smaller one or crop it.");
    setBusy(true);
    try {
      const res = await fetch("/api/claude/json", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "timetable", image: await fileToBase64(f), mediaType: f.type }),
      });
      const j = await res.json().catch(() => ({}));
      const days = res.ok ? cleanTT(j.data) : [];
      if (!days.length) setErr(res.ok ? "Couldn't find a timetable in that photo. Try a clearer one." : j.code === "no_key" ? "Add ANTHROPIC_API_KEY to .env.local first." : "Reading the photo failed. Try again.");
      else onSave(days);
    } catch {
      setErr("Reading the photo failed. Check your connection and try again.");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  const upload = (
    <div className="actions">
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && importPhoto(e.target.files[0])} />
      <button className="btn ghost sm" type="button" disabled={busy || editing} onClick={() => fileRef.current?.click()}>
        {busy ? "Reading photo…" : tt?.length ? "Replace from photo" : "Add from photo"}
      </button>
      {!editing && <button className="btn ghost sm" type="button" disabled={busy} onClick={() => { setErr(""); setEditing(true); }}>{tt?.length ? "Edit" : "Type it in"}</button>}
    </div>
  );

  const has = !!tt?.length;
  const f = has ? focusDay(tt!) : null;

  let k = "", v = "", s = "";
  const inLesson = (l: Lesson) => {
    const a = toMin(l.start), b = toMin(l.end);
    return !!f && a != null && b != null && f.nm >= a && f.nm < b;
  };
  if (f) {
    if (f.isToday) {
      const cur = f.d.lessons.find(inLesson);
      const nxt = f.d.lessons.find((l) => { const a = toMin(l.start); return a != null && a > f.nm; });
      if (cur) { k = "Now"; v = cur.subject; s = "Until " + cur.end + (cur.room ? " · room " + cur.room : "") + (nxt ? " · next: " + nxt.subject + " at " + nxt.start : " · last lesson today"); }
      else if (nxt) { k = "Next"; v = nxt.subject; s = "At " + nxt.start + (nxt.room ? " · room " + nxt.room : ""); }
      else { k = "Today"; v = f.d.lessons.length + " lessons"; s = "Your timetable has no times"; }
    } else {
      const l = f.d.lessons[0];
      k = f.label; v = l.subject; s = "First lesson" + (l.start ? " at " + l.start : "") + (l.room ? " · room " + l.room : "");
    }
  }
  const mc = f ? f.d.lessons.filter((l) => isMath(l.subject)).length : 0;
  const sub = !has ? "Not added yet" : !f ? "" : f.isToday ? "Today · " + f.d.day : f.label === "Tomorrow" ? "Next up: tomorrow, " + f.d.day : "Next up: " + f.d.day;
  const dayTitle = !f ? "" : f.isToday ? "Today's lessons" : f.label === "Tomorrow" ? "Tomorrow's lessons" : f.d.day + "'s lessons";

  return (
    <section className="card" {...(embedded ? {} : { id: "paneTimetable", role: "tabpanel", "aria-labelledby": "tabTimetable" })}>
      {onBack && <button className="linkbtn" type="button" style={{ alignSelf: "flex-start", paddingLeft: 0 }} onClick={onBack}>← Calendar</button>}
      <div className="outhead">
        <div><h1>Timetable</h1><p className="note">{editing ? "Editing your week" : sub}</p></div>
        {upload}
      </div>
      {editing && <TimetableEditor tt={tt} onSave={(days) => { onSave(days); setEditing(false); }} onCancel={() => setEditing(false)} />}
      {!has && !editing && <p className="note">No timetable yet. Add a photo of your timetable and Opti reads it, or type it in.</p>}
      {err && <div className="msg bad" role="alert">{err}</div>}
      {has && f && !editing && (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div className="ttgrid">
            <div className="now">
              <span className="k">{k}</span>
              <span className="v">{v}</span>
              <span className="s">{s}</span>
              {mc > 0 && <span className="chipm">{mc + (mc === 1 ? " maths lesson" : " maths lessons") + (f.isToday ? " today" : " that day")}</span>}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <h2>{dayTitle}</h2>
              <ul className="lessons">
                {f.d.lessons.map((l) => {
                  const b = toMin(l.end);
                  const cls = (f.isToday && inLesson(l) ? "cur" : "") + (f.isToday && b != null && f.nm >= b ? " done" : "");
                  return (
                    <li className={cls} key={l.n}>
                      <span className="t">{span(l) || "#" + l.n}</span>
                      <span className={"sub" + (isMath(l.subject) ? " math" : "")}>{l.subject}</span>
                      <span className="rm">{l.room || ""}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
          <h2>Week</h2>
          <WeekTable days={tt!} todayName={JSDAY[new Date().getDay()]} />
        </div>
      )}
    </section>
  );
}
