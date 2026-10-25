"use client";

import { useEffect, useRef, useState } from "react";
import { subjectColor, type Subject, type SubjectCode } from "@/lib/subjects";
import type { FoundExercise } from "@/lib/types";
import { matchNumbers, partsLabel } from "@/lib/homeworkPick";
import Prose from "./Prose";

export interface PhotoPick {
  subject: SubjectCode | null;
  exercises: FoundExercise[];
}

// The exercises Claude found on a homework photo: the student ticks (or types the numbers
// of) the ones they were set as homework. Those are saved to Notion as homework, the rest
// as extra practice, and Solve can start on the homework straight away.
export default function PhotoTasks({ pick, subjects, saving, err, onSave, onClose }: {
  pick: PhotoPick;
  subjects: Subject[];
  saving: boolean;
  err: string;
  onSave: (subject: SubjectCode, out: FoundExercise[], homework: FoundExercise[], solve: boolean) => void;
  onClose: () => void;
}) {
  const [subject, setSubject] = useState<SubjectCode | "">(pick.subject || "");
  const [chosen, setChosen] = useState<Set<number>>(new Set());
  const [nums, setNums] = useState("");
  const [parts, setParts] = useState<Map<number, string[]>>(new Map()); // sub-parts typed, e.g. 7b
  const [missing, setMissing] = useState<string[]>([]);
  const [keepRest, setKeepRest] = useState(true);
  const [pageFix, setPageFix] = useState("");
  const boxRef = useRef<HTMLDivElement>(null);
  const list = pick.exercises;
  const n = chosen.size;
  // A page typed by the student fills in exercises whose page Claude couldn't read.
  const typedPage = /^\d{1,4}$/.test(pageFix.trim()) ? Number(pageFix.trim()) : null;
  const withPage = (e: FoundExercise) => (e.page == null && typedPage != null ? { ...e, page: typedPage } : e);
  const noPage = list.some((e) => e.page == null);
  const marked = list.map((e, i) => withPage({ ...e, assigned: chosen.has(i), parts: chosen.has(i) ? parts.get(i) || [] : [] }));
  // What saving sends: new homework, the rest as extra practice (if kept), and saved
  // extra practice now ticked as homework.
  const out = marked.filter((e, i) => (list[i].saved ? e.assigned && !list[i].assigned : e.assigned || keepRest));
  const homework = marked.filter((e) => e.assigned);
  const rest = list.filter((e, i) => !e.saved && !chosen.has(i)).length;
  const nothingNew = !out.length;

  useEffect(() => {
    boxRef.current?.querySelector<HTMLElement>("input, select, button")?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !saving) onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  const toggle = (i: number) => setChosen((c) => { const x = new Set(c); if (x.has(i)) x.delete(i); else x.add(i); return x; });
  const everyOpen = list.map((_, i) => i).filter((i) => !list[i].saved);
  const allTicked = everyOpen.length > 0 && everyOpen.every((i) => chosen.has(i));

  // Typing "3, 5, 7b" ticks exactly those exercises.
  function typeNums(v: string) {
    setNums(v);
    if (!v.trim()) { setParts(new Map()); setMissing([]); return; }
    const m = matchNumbers(v, list);
    setChosen(new Set(m.picked.keys()));
    setParts(m.picked);
    setMissing(m.missing);
  }

  const solveLabel = n > 6 ? "Save and solve the first 6" : n > 1 ? `Save and solve all ${n}` : "Save and solve";
  const extraN = out.filter((e) => !e.assigned).length;
  const saveLabel = nothingNew ? "Nothing new to save" : n ? "Save" : `Save ${extraN} as extra practice`;

  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget && !saving) onClose(); }}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="ptTitle" ref={boxRef}>
        <div className="outhead">
          <h1 id="ptTitle">{list.length ? "Which ones are your homework?" : "No exercises found"}</h1>
          <button type="button" className="x" aria-label="Close" disabled={saving} onClick={onClose}>×</button>
        </div>

        {list.length > 0 ? (
          <>
            <p className="note">
              Claude found {list.length} {list.length === 1 ? "exercise" : "exercises"}. Tick the ones you were set, or type their numbers.
              Only those count toward finishing your homework; the rest are kept as extra practice.
            </p>
            <div className="ptsubj">
              <label className="lbl" htmlFor="ptSubject">Subject</label>
              <select className="field" id="ptSubject" value={subject} onChange={(e) => setSubject(e.target.value as SubjectCode)}>
                {!pick.subject && <option value="">Claude wasn&apos;t sure. Pick one</option>}
                {subjects.map((s) => <option key={s.code} value={s.code}>{s.code} · {s.name}</option>)}
              </select>
              {subject && <span className="swatch" style={{ background: subjectColor(subjects, subject) }} />}
            </div>
            <div className="ptnums">
              <label className="lbl" htmlFor="ptNums">Homework numbers <span style={{ color: "var(--muted)", fontWeight: 400 }}>(optional)</span></label>
              <input className="field" id="ptNums" type="text" autoComplete="off" placeholder="e.g. 3, 5, 7b" value={nums} onChange={(e) => typeNums(e.target.value)} />
              {missing.length > 0 && <span className="note" role="status">Not on the photo: {missing.join(", ")}</span>}
            </div>
            {noPage && (
              <div className="ptsubj">
                <label className="lbl" htmlFor="ptPage">Textbook page <span style={{ color: "var(--muted)", fontWeight: 400 }}>(Claude couldn&apos;t read it; optional)</span></label>
                <input className="field" id="ptPage" type="text" inputMode="numeric" autoComplete="off" placeholder="e.g. 28" style={{ maxWidth: 120 }} value={pageFix} onChange={(e) => setPageFix(e.target.value)} />
              </div>
            )}

            {everyOpen.length > 1 && (
              <button type="button" className="linkbtn" style={{ alignSelf: "flex-start" }} onClick={() => { setChosen(allTicked ? new Set() : new Set(everyOpen)); setParts(new Map()); }}>
                {allTicked ? "Untick all" : "All of them are homework"}
              </button>
            )}

            <ul className="ptlist">
              {list.map((e, i) => {
                const on = chosen.has(i);
                const pp = on ? parts.get(i) || [] : [];
                return (
                  <li key={i} className={on ? "on" : ""}>
                    <label>
                      <input type="checkbox" checked={on} onChange={() => { toggle(i); setParts((m) => { const x = new Map(m); x.delete(i); return x; }); }} />
                      <span className="pthead">
                        <b>{e.exercise}{pp.length ? " " + partsLabel(pp) : ""} · {e.name}</b>
                        <span className="meta">
                          {e.page != null ? `p. ${e.page}` : typedPage != null ? `p. ${typedPage}` : "page unknown"}
                          {e.figure ? " · has a drawing" : ""}
                          {pp.length ? ` · only ${pp.length === 1 ? "part" : "parts"} ${partsLabel(pp)}` : ""}
                        </span>
                        {e.saved && <span className="pill done">{e.assigned ? "Already homework" : on ? "Saved as extra; becomes homework" : "Saved as extra practice"}</span>}
                      </span>
                    </label>
                    <div className="pttext"><Prose text={e.text} /></div>
                  </li>
                );
              })}
            </ul>

            {rest > 0 && (
              <label className="ptkeep">
                <input type="checkbox" checked={keepRest} onChange={(e) => setKeepRest(e.target.checked)} />
                <span>Also save the other {rest} as extra practice</span>
              </label>
            )}
          </>
        ) : (
          <p className="note">Claude couldn&apos;t find any exercises in that photo. Try a sharper, closer one.</p>
        )}

        {err && <div className="msg bad" role="alert">{err}</div>}

        <div className="ptbar">
          <button type="button" className="btn ghost" disabled={saving} onClick={onClose}>Cancel</button>
          {list.length > 0 && (
            <>
              <button type="button" className="btn ghost" disabled={saving || !subject || nothingNew} onClick={() => subject && onSave(subject, out, homework, false)}>
                {saveLabel}
              </button>
              <button type="button" className="btn" disabled={saving || !n || !subject} onClick={() => subject && onSave(subject, out, homework, true)}>
                {saving ? "Saving…" : solveLabel}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
