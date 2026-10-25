"use client";

import { useEffect, useRef, useState } from "react";
import { subjectColor, type Subject, type SubjectCode } from "@/lib/subjects";
import type { FoundExercise } from "@/lib/types";
import Prose from "./Prose";

export interface PhotoPick {
  subject: SubjectCode | null;
  exercises: FoundExercise[];
}

// The exercises Claude found on a homework photo, as options: the student ticks
// the ones they were set, then saves them to Notion (and can start solving).
export default function PhotoTasks({ pick, subjects, saving, err, onSave, onClose }: {
  pick: PhotoPick;
  subjects: Subject[];
  saving: boolean;
  err: string;
  onSave: (subject: SubjectCode, chosen: FoundExercise[], solve: boolean) => void;
  onClose: () => void;
}) {
  const [subject, setSubject] = useState<SubjectCode | "">(pick.subject || "");
  const [chosen, setChosen] = useState<Set<number>>(new Set());
  const [pageFix, setPageFix] = useState("");
  const boxRef = useRef<HTMLDivElement>(null);
  const list = pick.exercises;
  const n = chosen.size;
  // A page typed by the student fills in exercises whose page Claude couldn't read.
  const typedPage = /^\d{1,4}$/.test(pageFix.trim()) ? Number(pageFix.trim()) : null;
  const picked = list.filter((_, i) => chosen.has(i)).map((e) => (e.page == null && typedPage != null ? { ...e, page: typedPage } : e));
  const noPage = list.some((e) => e.page == null);
  const allSaved = picked.length > 0 && picked.every((e) => e.saved);

  useEffect(() => {
    boxRef.current?.querySelector<HTMLElement>("input, select, button")?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !saving) onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  const toggle = (i: number) => setChosen((c) => { const x = new Set(c); if (x.has(i)) x.delete(i); else x.add(i); return x; });
  const everyOpen = list.map((_, i) => i).filter((i) => !list[i].saved);
  const allTicked = everyOpen.length > 0 && everyOpen.every((i) => chosen.has(i));

  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget && !saving) onClose(); }}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="ptTitle" ref={boxRef}>
        <div className="outhead">
          <h1 id="ptTitle">{list.length ? `Claude found ${list.length} ${list.length === 1 ? "exercise" : "exercises"}` : "No exercises found"}</h1>
          <button type="button" className="x" aria-label="Close" disabled={saving} onClick={onClose}>×</button>
        </div>

        {list.length > 0 ? (
          <>
            <p className="note">Tick the ones you were set. Only those are saved to Homework in Notion.</p>
            <div className="ptsubj">
              <label className="lbl" htmlFor="ptSubject">Subject</label>
              <select className="field" id="ptSubject" value={subject} onChange={(e) => setSubject(e.target.value as SubjectCode)}>
                {!pick.subject && <option value="">Claude wasn&apos;t sure. Pick one</option>}
                {subjects.map((s) => <option key={s.code} value={s.code}>{s.code} · {s.name}</option>)}
              </select>
              {subject && <span className="swatch" style={{ background: subjectColor(subjects, subject) }} />}
            </div>
            {noPage && (
              <div className="ptsubj">
                <label className="lbl" htmlFor="ptPage">Textbook page <span style={{ color: "var(--muted)", fontWeight: 400 }}>(Claude couldn&apos;t read it; optional)</span></label>
                <input className="field" id="ptPage" type="text" inputMode="numeric" autoComplete="off" placeholder="e.g. 28" style={{ maxWidth: 120 }} value={pageFix} onChange={(e) => setPageFix(e.target.value)} />
              </div>
            )}

            {everyOpen.length > 1 && (
              <button type="button" className="linkbtn" style={{ alignSelf: "flex-start" }} onClick={() => setChosen(allTicked ? new Set() : new Set(everyOpen))}>
                {allTicked ? "Untick all" : "Tick all new ones"}
              </button>
            )}

            <ul className="ptlist">
              {list.map((e, i) => (
                <li key={i} className={chosen.has(i) ? "on" : ""}>
                  <label>
                    <input type="checkbox" checked={chosen.has(i)} onChange={() => toggle(i)} />
                    <span className="pthead">
                      <b>{e.exercise} · {e.name}</b>
                      <span className="meta">
                        {e.page != null ? `p. ${e.page}` : typedPage != null ? `p. ${typedPage}` : "page unknown"}
                        {e.figure ? " · has a drawing" : ""}
                      </span>
                      {e.saved && <span className="pill done">Already in Notion</span>}
                    </span>
                  </label>
                  <div className="pttext"><Prose text={e.text} /></div>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="note">Claude couldn&apos;t find any exercises in that photo. Try a sharper, closer one.</p>
        )}

        {err && <div className="msg bad" role="alert">{err}</div>}

        <div className="ptbar">
          <button type="button" className="btn ghost" disabled={saving} onClick={onClose}>Cancel</button>
          {list.length > 0 && (
            <>
              <button type="button" className="btn ghost" disabled={saving || !n || !subject || allSaved} onClick={() => subject && onSave(subject, picked, false)}>
                {allSaved ? "Already saved" : `Save ${n || ""} to Notion`.replace("  ", " ")}
              </button>
              <button type="button" className="btn" disabled={saving || !n || !subject} onClick={() => subject && onSave(subject, picked, true)}>
                {saving ? "Saving…" : n > 6 ? "Save and solve the first 6" : n > 1 ? `Save and solve all ${n}` : "Save and solve"}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
