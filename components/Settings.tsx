"use client";

import { useState } from "react";
import { SPEEDS, type Speed } from "@/lib/layout";
import type { Day } from "@/lib/timetable";
import Invites from "./Invites";
import Timetable from "./Timetable";
import { useArmed } from "./useArmed";
import { SOLVE_LAYOUTS, getSolveLayout, setSolveLayout, type SolveLayout } from "@/lib/solveLayout";

export interface WipeCounts { tasks: number; notes: number; subjects: number }

export default function Settings(props: {
  speed: Speed;
  onSpeed: (s: Speed) => void;
  goalMin: number | null;
  onGoal: (min: number | null) => void;
  tt: Day[] | null;
  onTt: (days: Day[] | null) => void;
  counts: WipeCounts | null; // null while Notion loads
  notionOk: boolean;
  onWipe: () => Promise<string>; // resolves to a message for the student
  sessions: number;
  onClearDevice: () => void;
  email: string; // "" when Opti runs without accounts
  owner: boolean; // the owner also manages who can log in
}) {
  const [goalIn, setGoalIn] = useState(props.goalMin ? String(props.goalMin / 60) : "");
  const [goalMsg, setGoalMsg] = useState("");
  const [ttArmed, armTt] = useArmed();
  const [devArmed, armDev] = useArmed();
  const [lay, setLay] = useState<SolveLayout>(getSolveLayout);
  const [devMsg, setDevMsg] = useState("");
  const [confirm, setConfirm] = useState("");
  const [wiping, setWiping] = useState(false);
  const [wipeMsg, setWipeMsg] = useState<{ text: string; bad: boolean } | null>(null);
  const c = props.counts;
  const total = c ? c.tasks + c.notes + c.subjects : 0;

  function saveGoal() {
    const h = parseFloat(goalIn);
    if (!goalIn.trim()) { props.onGoal(null); return setGoalMsg("Goal removed."); }
    if (!(h > 0 && h <= 80)) return setGoalMsg("Enter hours per week between 0.5 and 80, for example 6.");
    props.onGoal(Math.round(h * 60));
    setGoalMsg(`Saved: ${h} h per week.`);
  }

  async function wipe() {
    if (confirm !== "DELETE" || wiping) return;
    setWiping(true);
    setWipeMsg(null);
    try {
      setWipeMsg({ text: await props.onWipe(), bad: false });
      setConfirm("");
    } catch (e) {
      setWipeMsg({ text: (e as Error).message || "Deleting failed. Try again.", bad: true });
    } finally {
      setWiping(false);
    }
  }

  return (
    <section id="paneSettings" role="tabpanel" aria-labelledby="tabSettings" className="settings">
      <div>
        <h1>Settings</h1>
        <p className="note">Saved on this device as you change them.</p>
      </div>

      {props.email && (
        <div className="card">
          <div>
            <h2>Account</h2>
            <p className="note">Logged in as <strong>{props.email}</strong>. Your homework, notes, subjects, tests, events and flashcards are saved to this account.</p>
          </div>
          <form method="post" action="/api/logout" className="row">
            <button className="btn ghost sm" type="submit">Log out</button>
          </form>
        </div>
      )}

      {props.email && props.owner && <Invites />}

      <div className="card">
        <div className="kinds speeds" role="radiogroup" aria-label="Answer speed">
          {SPEEDS.map((s) => (
            <label key={s.key} className={"kindopt" + (props.speed === s.key ? " on" : "")}>
              <input type="radio" name="speed" checked={props.speed === s.key} onChange={() => props.onSpeed(s.key)} />
              <span><b>{s.name}</b><small>{s.desc}</small></span>
            </label>
          ))}
        </div>
      </div>

      <div className="card">
        <div>
          <h2>Solve layout</h2>
          <p className="note">Where maths Solve puts the exercise, the map and the solution. On a phone they always stack.</p>
        </div>
        <div className="kinds lays" role="radiogroup" aria-label="Solve layout">
          {SOLVE_LAYOUTS.map((l) => (
            <label key={l.key} className={"kindopt layopt" + (lay === l.key ? " on" : "")}>
              <input type="radio" name="solvelayout" checked={lay === l.key} onChange={() => { setLay(l.key); setSolveLayout(l.key); }} />
              <span className={"laysk sk-" + l.key} aria-hidden="true"><i className="e" /><i className="m" /><i className="s" /></span>
              <span><b>{l.name}</b><small>{l.desc}</small></span>
            </label>
          ))}
        </div>
      </div>

      <div className="card">
        <div>
          <h2>Weekly goal</h2>
          <p className="note">Hours of study per week. Home and Progress show how close you are.</p>
        </div>
        <div className="row">
          <input className="field" id="setGoal" aria-label="Hours per week" type="number" min={0.5} max={80} step={0.5} inputMode="decimal" style={{ width: 110 }} placeholder="e.g. 6" value={goalIn} onChange={(e) => setGoalIn(e.target.value)} />
          <button className="btn ghost sm" type="button" onClick={saveGoal}>Save goal</button>
          {goalMsg && <span className="note" role="status">{goalMsg}</span>}
        </div>
      </div>

      <div className="setblock">
        <Timetable tt={props.tt} onSave={props.onTt} embedded />
        {!!props.tt?.length && (
          <button className="linkbtn danger" type="button" onClick={() => (ttArmed ? props.onTt(null) : armTt())}>{ttArmed ? "Tap again to remove the timetable" : "Remove timetable"}</button>
        )}
      </div>

      <div className="card">
        <div>
          <h2>This device</h2>
          <p className="note">Your study time ({props.sessions} {props.sessions === 1 ? "session" : "sessions"}), the running timer, the last answer and the pinned exercise are kept only in this browser.</p>
        </div>
        <div className="row">
          <button className="btn ghost sm" type="button" onClick={() => { if (!devArmed) return armDev(); props.onClearDevice(); setDevMsg("Cleared this device's study history."); }}>
            {devArmed ? "Tap again to clear" : "Clear study history on this device"}
          </button>
          {devMsg && <span className="note" role="status">{devMsg}</span>}
        </div>
      </div>

      <div className="card danger">
        <div>
          <h2>Danger zone</h2>
          <p className="note">
            Deletes everything Opti saved in Notion: {c ? <><b>{c.tasks}</b> homework {c.tasks === 1 ? "task" : "tasks"}, <b>{c.notes}</b> Notebook {c.notes === 1 ? "note" : "notes"} and <b>{c.subjects}</b> of your own {c.subjects === 1 ? "subject or topic" : "subjects and topics"}</> : "your homework, Notebook and own subjects"}, plus your tests and calendar events.
            They go to Notion&apos;s trash, where you can restore them for 30 days. The databases themselves stay.
          </p>
        </div>
        <label className="lbl" htmlFor="wipeConfirm">Type DELETE to confirm</label>
        <div className="row">
          <input className="field" id="wipeConfirm" autoComplete="off" spellCheck={false} style={{ maxWidth: 200 }} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          <button className="btn dangerbtn" type="button" disabled={confirm !== "DELETE" || wiping || !props.notionOk || (!!c && total === 0)} onClick={wipe}>
            {wiping ? "Deleting… this can take a minute" : "Delete all Notion data"}
          </button>
        </div>
        {!props.notionOk && <p className="note">Notion isn&apos;t connected.</p>}
        {wipeMsg && <div className={"msg " + (wipeMsg.bad ? "bad" : "ok")} role="status">{wipeMsg.text}</div>}
      </div>
    </section>
  );
}
