"use client";

import { useEffect, useRef, useState } from "react";
import { JSDAY } from "@/lib/time";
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

// `embedded`: shown inside Settings rather than as its own tab.
export default function Timetable({ tt, onSave, embedded = false }: { tt: Day[] | null; onSave: (days: Day[]) => void; embedded?: boolean }) {
  const [, tick] = useState(0);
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
      <button className="btn ghost sm" type="button" disabled={busy} onClick={() => fileRef.current?.click()}>
        {busy ? "Reading photo…" : tt?.length ? "Replace from photo" : "Add from photo"}
      </button>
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
      <div className="outhead">
        <div><h1>Timetable</h1><p className="note">{sub}</p></div>
        {upload}
      </div>
      {!has && <p className="note">No timetable yet. Add a photo of your timetable and Opti reads it.</p>}
      {err && <div className="msg bad" role="alert">{err}</div>}
      {has && f && (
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
