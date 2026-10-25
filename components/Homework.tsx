"use client";

import { useRef, useState } from "react";
import { ACT_NAME, subjectColor, type Mode, type Subject } from "@/lib/subjects";
import { DAY, JSDAY, dayKey, dur, shortDate, startOfDay, weekStart } from "@/lib/time";
import type { Session } from "@/lib/types";
import { useArmed } from "./useArmed";

function stat(list: Session[]) {
  const ms = list.reduce((t, x) => t + (x.ms || 0), 0);
  const solve = list.filter((x) => x.act === "solve");
  const done = solve.filter((x) => x.status === "done");
  const rate = solve.length ? done.length / solve.length : null;
  const avg = done.length ? done.reduce((t, x) => t + x.ms, 0) / done.length : null;
  return { ms, n: list.length, solve: solve.length, done: done.length, rate, avg };
}
const pct = (r: number | null) => (r == null ? "—" : Math.round(r * 100) + "%");

function streak(sessions: Session[], now: number) {
  const days = new Set(sessions.map((x) => dayKey(x.start)));
  let t = startOfDay(now);
  if (!days.has(dayKey(t))) t -= DAY;
  let n = 0;
  while (days.has(dayKey(t))) { n++; t -= DAY; }
  return n;
}

// Study minutes per day, stacked by subject. The dashboard shows the last 7 days.
export function Chart({ sessions, now, subjects, days = 14 }: { sessions: Session[]; now: number; subjects: Subject[]; days?: number }) {
  const [tip, setTip] = useState<{ i: number; left: number } | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const today = startOfDay(now);
  const data = Array.from({ length: days }, (_, k) => today - (days - 1 - k) * DAY).map((d) => {
    const by: Record<string, number> = {};
    sessions.filter((x) => x.start >= d && x.start < d + DAY).forEach((x) => { by[x.subject] = (by[x.subject] || 0) + x.ms; });
    return { d, by, total: Object.values(by).reduce((a, b) => a + b, 0) };
  });
  const maxMin = Math.max(30, ...data.map((x) => x.total / 60000));
  const step = maxMin <= 60 ? 15 : maxMin <= 180 ? 30 : 60;
  const top = Math.ceil(maxMin / step) * step;
  const W = 700, H = 240, L = 44, R = 8, T = 10, B = 28;
  const pw = W - L - R, ph = H - T - B, bw = pw / days;
  const y = (m: number) => T + ph - (m / top) * ph;
  const grid: number[] = [];
  for (let v = 0; v <= top; v += step) grid.push(v);

  const show = (i: number, el: SVGRectElement) => {
    const box = boxRef.current;
    if (!box) return;
    const br = box.getBoundingClientRect(), r = el.getBoundingClientRect();
    const tw = tipRef.current?.offsetWidth || 170;
    const left = Math.max(0, Math.min(r.left - br.left + r.width / 2 - tw / 2, br.width - tw));
    setTip({ i, left });
  };
  const t = tip ? data[tip.i] : null;

  return (
    <div className="chartbox" ref={boxRef} onMouseLeave={() => setTip(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Study minutes per day for the last ${days} days, by subject`}>
        {grid.map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} style={{ stroke: "var(--line)" }} strokeWidth={1} />
            <text x={L - 8} y={y(v) + 4} textAnchor="end" style={{ fill: "var(--muted)" }} fontSize={11}>{v >= 60 && v % 60 === 0 ? v / 60 + "h" : v + "m"}</text>
          </g>
        ))}
        {data.map((x, i) => {
          const cx = L + i * bw, w = Math.min(28, bw * 0.62), bx = cx + (bw - w) / 2;
          let acc = 0;
          const isToday = x.d === today;
          return (
            <g key={x.d}>
              {subjects.map((s) => {
                const m = (x.by[s.code] || 0) / 60000;
                if (!m) return null;
                const y1 = y(acc + m), y0 = y(acc);
                acc += m;
                return <rect key={s.code} x={bx} y={y1} width={w} height={Math.max(1, y0 - y1 - 2)} rx={3} fill={s.color} />;
              })}
              <text x={cx + bw / 2} y={H - 9} textAnchor="middle" style={{ fill: isToday ? "var(--fg)" : "var(--muted)" }} fontSize={11} fontWeight={isToday ? 600 : undefined}>{new Date(x.d).getDate()}</text>
              <rect x={cx} y={T} width={bw} height={ph} fill="transparent" onMouseEnter={(e) => show(i, e.currentTarget)} onClick={(e) => show(i, e.currentTarget)} />
            </g>
          );
        })}
      </svg>
      {t && (
        <div className="tip" ref={tipRef} style={{ left: tip!.left, top: 0 }}>
          <b>{new Date(t.d).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })} · {dur(t.total)}</b>
          {t.total ? (
            subjects.filter((s) => t.by[s.code]).map((s) => (
              <div key={s.code}><span><span className="swatch" style={{ background: s.color }} />{s.code}</span><span>{dur(t.by[s.code])}</span></div>
            ))
          ) : (
            <div><span>No study time</span></div>
          )}
        </div>
      )}
    </div>
  );
}

function SessionRow({ x, color, onDelete }: { x: Session; color: string; onDelete: (id: string) => void }) {
  const [armed, arm] = useArmed();
  return (
    <li>
      <span className="when">{shortDate(x.start) + " " + new Date(x.start).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}</span>
      <span className="swatch" style={{ background: color }} />
      <span className="what"><b>{x.subject} · {ACT_NAME[x.act] || "Study"}</b>{x.task && <> <span className="note" style={{ display: "inline" }}>{x.task}</span></>}</span>
      <span className="dur">{dur(x.ms)}</span>
      <span className={"pill " + (x.status === "done" ? "done" : "nd")}>{x.status === "done" ? "Finished" : "Not finished"}</span>
      <button className="linkbtn" type="button" onClick={() => (armed ? onDelete(x.id) : arm())}>{armed ? "Tap again" : "Delete"}</button>
    </li>
  );
}

// The Progress tab: study time and finished work, for the subjects of one mode.
export default function Homework({ sessions, subjects, mode, goalMin, onGoal, onDelete }: { sessions: Session[]; subjects: Subject[]; mode: Mode; goalMin: number | null; onGoal: (min: number) => void; onDelete: (id: string) => void }) {
  const explore = mode === "explore";
  const main = explore ? "Learn" : "Solve";
  const [range, setRange] = useState<"7" | "30" | "all">("7");
  const [goalIn, setGoalIn] = useState(goalMin ? String(goalMin / 60) : "");
  const [goalErr, setGoalErr] = useState("");
  const [now] = useState(() => Date.now()); // the pane remounts on every visit, so this stays fresh

  const wk = sessions.filter((x) => x.start >= weekStart(now)).reduce((t, x) => t + x.ms, 0);
  const gp = goalMin ? Math.min(100, Math.round((wk / (goalMin * 60000)) * 100)) : 0;
  const goalTxt = goalErr || (goalMin ? `${dur(wk)} of ${dur(goalMin * 60000)} this week (${gp}%)` : `This week: ${dur(wk)}. Set a goal below.`);

  const seg = (
    <div className="seg" role="group" aria-label="Time range">
      {(["7", "30", "all"] as const).map((r) => (
        <button type="button" key={r} aria-pressed={range === r} onClick={() => setRange(r)}>{r === "all" ? "All time" : r + " days"}</button>
      ))}
    </div>
  );
  const head = (
    <div className="outhead">
      <div><h1>Progress</h1><p className="note">{explore ? "Every Learn, Conspect or Flashcards session on your topics, timed until you press Finished." : "Every Solve, Conspect or Flashcards session, timed until you press Finished."}</p></div>
      {seg}
    </div>
  );

  if (!sessions.length) {
    return (
      <section id="paneStats" role="tabpanel" aria-labelledby="tabStats" style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        {head}
        <p className="note">No timed sessions yet. Pick a {explore ? "topic" : "subject"}, press {main}, Conspect or Flashcards, and press Finished when you&apos;re done. Your results show up here.</p>
      </section>
    );
  }

  const cutoff = range === "all" ? 0 : startOfDay(now) - (Number(range) - 1) * DAY;
  const list = sessions.filter((x) => x.start >= cutoff);
  const all = stat(list);
  const prev = stat(range === "all" ? [] : sessions.filter((x) => x.start >= cutoff - Number(range) * DAY && x.start < cutoff));
  const change = range !== "all" && prev.ms > 0 ? Math.round(((all.ms - prev.ms) / prev.ms) * 100) : null;
  const st = streak(sessions, now);
  const kp: [string, string, string][] = [
    ["Total time", dur(all.ms), change == null ? (range === "all" ? "all sessions" : "nothing to compare yet") : (change >= 0 ? "+" : "") + change + "% vs previous " + range + " days"],
    [explore ? "Lessons finished" : "Homework completion", pct(all.rate), all.solve ? all.done + " of " + all.solve + (explore ? " lessons finished" : " tasks finished") : `no ${main} sessions yet`],
    [explore ? "Average per lesson" : "Average per task", all.avg == null ? "—" : dur(all.avg), explore ? "finished Learn lessons" : "finished Solve tasks"],
    ["Sessions", String(all.n), list.filter((x) => x.act !== "solve").length + " other study sessions"],
    ["Streak", st + (st === 1 ? " day" : " days"), st ? "in a row with study time" : "study today to start one"],
  ];

  const rows = subjects.map((s) => {
    const mine = list.filter((x) => x.subject === s.code);
    return { s, st: stat(mine), last: mine.sort((a, b) => b.start - a.start)[0] };
  });
  const maxMs = Math.max(1, ...rows.map((r) => r.st.ms));

  const ins: string[] = [];
  const used = rows.filter((r) => r.st.ms > 0).sort((a, b) => b.st.ms - a.st.ms);
  if (used.length) ins.push(`Most time goes to ${used[0].s.code}: ${dur(used[0].st.ms)}, ${Math.round((used[0].st.ms / Math.max(1, all.ms)) * 100)}% of the total.`);
  const slow = rows.filter((r) => r.st.avg != null && r.st.done >= 2).sort((a, b) => b.st.avg! - a.st.avg!)[0];
  if (slow) ins.push(`Longest tasks: ${slow.s.code}, ${dur(slow.st.avg!)} per finished task on average.`);
  const weak = rows.filter((r) => r.st.solve >= 3 && r.st.rate! < 0.7).sort((a, b) => a.st.rate! - b.st.rate!)[0];
  if (weak) ins.push(`${weak.s.code} has the lowest completion (${pct(weak.st.rate)}). Try the practice part of Solve before the full task.`);
  const idle = subjects.filter((s) => !list.some((x) => x.subject === s.code));
  if (idle.length && idle.length < subjects.length) ins.push("No time logged for " + idle.map((s) => s.code).join(", ") + " in this range.");
  const byDow = [0, 0, 0, 0, 0, 0, 0];
  list.forEach((x) => { byDow[new Date(x.start).getDay()] += x.ms; });
  const best = byDow.indexOf(Math.max(...byDow));
  if (list.length >= 5 && byDow[best] > 0) ins.push(`You study most on ${JSDAY[best]}s.`);
  if (change != null) ins.push(change >= 0 ? `Up ${change}% on the previous ${range} days.` : `Down ${Math.abs(change)}% on the previous ${range} days.`);

  const recent = sessions.slice().sort((a, b) => b.start - a.start).slice(0, 15);

  return (
    <section id="paneStats" role="tabpanel" aria-labelledby="tabStats" style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {head}
      <div className="kpis">
        {kp.map((k) => (
          <div className="kpi" key={k[0]}><span className="l">{k[0]}</span><span className="v">{k[1]}</span><span className="d">{k[2]}</span></div>
        ))}
      </div>
      <div className="card">
        <div className="outhead"><h2>Weekly goal</h2><span className="note">{goalTxt}</span></div>
        <div className="goalbar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={gp} aria-label="Weekly goal progress">
          <div style={{ width: gp + "%", background: gp >= 100 ? "var(--ok)" : "var(--accent)" }} />
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <label className="lbl" htmlFor="goalIn">Hours per week</label>
          <input className="field" id="goalIn" type="number" min={0.5} max={60} step={0.5} inputMode="decimal" style={{ width: 100 }} value={goalIn} onChange={(e) => setGoalIn(e.target.value)} />
          <button className="btn ghost sm" type="button" onClick={() => {
            const h = parseFloat(goalIn);
            if (!(h > 0)) return setGoalErr("Enter how many hours per week, for example 6.");
            setGoalErr("");
            onGoal(Math.round(h * 60));
          }}>Save goal</button>
        </div>
      </div>
      <div className="card">
        <div className="outhead">
          <h2>Last 14 days</h2>
          <div className="legend">{subjects.map((s) => <span key={s.code}><span className="swatch" style={{ background: s.color }} />{s.code}</span>)}</div>
        </div>
        <Chart sessions={sessions} now={now} subjects={subjects} />
      </div>
      <div className="card">
        <h2>By subject</h2>
        <div className="tablewrap">
          <table className="subj-t">
            <thead><tr><th scope="col">{explore ? "Topic" : "Subject"}</th><th scope="col">Time</th><th scope="col">Sessions</th><th scope="col">Completion</th><th scope="col">Avg per task</th><th scope="col">Last</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.s.code}>
                  <td><span className="hbar"><span className="swatch" style={{ background: r.s.color }} /><b>{r.s.code}</b></span></td>
                  <td><span className="hbar"><i style={{ width: Math.round((r.st.ms / maxMs) * 120), background: r.s.color }} />{dur(r.st.ms)}</span></td>
                  <td>{r.st.n}</td>
                  <td>{pct(r.st.rate)}{r.st.solve ? <> <span className="note" style={{ display: "inline" }}>({r.st.done}/{r.st.solve})</span></> : null}</td>
                  <td>{r.st.avg == null ? "—" : dur(r.st.avg)}</td>
                  <td>{r.last ? shortDate(r.last.start) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="card">
        <h2>What stands out</h2>
        <ul className="insights">{(ins.length ? ins : ["Log a few more sessions to see patterns."]).map((t) => <li key={t}>{t}</li>)}</ul>
      </div>
      <div className="card">
        <h2>Recent sessions</h2>
        <ul className="sessions">{recent.map((x) => <SessionRow key={x.id} x={x} color={subjectColor(subjects, x.subject)} onDelete={onDelete} />)}</ul>
      </div>
    </section>
  );
}
