"use client";

import { useEffect, useRef, useState } from "react";
import { UiError, getJson, painter, postJson, readStream } from "@/lib/client";
import type { TestPhoto } from "@/lib/notion";
import { photoError, readPhoto } from "@/lib/photos";
import { reviewHeads, reviewPrompt, sectionOf, selfTestPrompt, testCardsPrompt, type TestMaterial } from "@/lib/prompts";
import { cleanSelfTest, recallScore, saveRecallScore, selfTestFromMd, selfTestToMd, type PracticeEx, type RecallQ, type SelfTest } from "@/lib/selfTest";
import { findSubject, type Subject, type SubjectCode } from "@/lib/subjects";
import { addCards, limitsFor, loadBuried, loadCache, loadDecks, loadLog, reviewsToday, saveCache, saveDecks } from "@/lib/cardSync";
import { deckCounts, inDeck } from "@/lib/srs";
import { STUDY_GOAL_MS, daysUntil, isUpcoming, readiness, testDate, testDeck, whenText } from "@/lib/tests";
import { dur, shortDate } from "@/lib/time";
import { THEORY_KINDS, type Card, type NoteKind, type NoteRow, type Photo, type Session, type TaskRow, type TestRow } from "@/lib/types";
import Prose from "./Prose";
import { useArmed } from "./useArmed";

// Tests on the Revise tab (atsiskaitymai). A test is made from theory picked in the Notebook
// (it fills up by itself as Solve tasks are finished) and photos the student adds: the
// teacher's topic list, textbook pages, notes. Claude first writes a review of the essential
// info and methods, then a test to prepare with: active recall questions and practice
// exercises. What it makes goes back to the Notebook, linked to the test. Flashcards go into
// the test's own deck (testDeck), studied with spaced repetition next door in Flashcards.
// Older tests were made from homework topics; their homework still feeds the review.

type OutKind = "review" | "mock" | "cards";
type View = "review" | "sheet" | "mock" | "cards" | "theory"; // theory: the Notebook notes picked for the test
const OUT_TITLE: Record<OutKind, string> = { review: "Review", mock: "Test", cards: "Flashcards" };
// Notebook notes linked to an older test's homework that feed its review.
const INPUT_KINDS: NoteKind[] = ["formulas", "solution", "conspect", "cards", "theory"];
const INPUT_NAME: Partial<Record<NoteKind, string>> = { formulas: "Formulas", solution: "Full solution", conspect: "Conspect", cards: "Flashcards", theory: "Theory" };

// Page bodies read from Notion this visit, so a second review doesn't read them again.
const pageCache = new Map<string, string>();

async function readPages(ids: string[], onProgress: (done: number, all: number) => void) {
  const need = [...new Set(ids)].filter((id) => !pageCache.has(id));
  for (let i = 0; i < need.length; i += 6) {
    onProgress(i, need.length);
    const j = await getJson("/api/pages?ids=" + need.slice(i, i + 6).join(","));
    for (const p of j.pages as { id: string; md: string }[]) pageCache.set(p.id, p.md);
  }
}

// Like the Subjects tab: the title already starts with the exercise number.
const taskLabel = (t: TaskRow) => (t.page != null ? `p. ${t.page} · ` : "") + t.title;
const coursePos = (t: TaskRow) => (t.page ?? 1e6) * 1e13 + t.added;
const cap = (s: string, n: number) => (s.length > n ? s.slice(0, n) + "\n…" : s);

// A Flashcards note as Notion gives it back: "- question" with the answer indented under it.
function parseCards(md: string): Card[] {
  return md.split(/^- /m).slice(1).map((b) => {
    const [q, ...rest] = b.split("\n");
    return { q: q.trim(), a: rest.map((l) => l.replace(/^ {2}/, "")).join("\n").trim() };
  }).filter((c) => c.q);
}

// A test's deck as this device last saw it: how many cards, and how many to study today.
export function deckInfo(t: Pick<TestRow, "subject" | "name">, now = Date.now()) {
  const deck = testDeck(t);
  const cards = (loadCache() || []).filter((c) => inDeck(c.deck, deck));
  const n = deckCounts(cards, deck, now, limitsFor(loadDecks(), deck), loadBuried(now), reviewsToday(loadLog(), deck, now));
  return { deck, total: cards.length, todo: n.new + n.learn + n.due, due: n.due };
}

// Puts flashcards into the test's deck, leaving out any whose question is already there.
async function toDeck(t: TestRow, list: Card[]) {
  const deck = testDeck(t);
  const have = new Set((loadCache() || []).filter((c) => c.deck === deck).map((c) => c.front.trim()));
  const fresh = list.filter((c) => !have.has(c.q.trim()));
  const r = await addCards(fresh.map((c) => ({ front: c.q, back: c.a, deck, tags: ["test"], cloze: 0 })));
  if (r.made.length) {
    saveCache((loadCache() || []).concat(r.made));
    saveDecks({ ...loadDecks(), last: deck });
  }
  return r.err;
}

interface Props {
  subjects: Subject[]; // School subjects
  tasks: TaskRow[] | null;
  notes: NoteRow[] | null;
  tests: TestRow[] | null;
  err: string;
  sessions: Session[];
  claudeOk: boolean;
  notionOk: boolean;
  openId: string | null;
  activeTestId: string | null;
  onOpen: (id: string | null) => void;
  onTests: (f: (cur: TestRow[]) => TestRow[]) => void;
  onNotes: (f: (cur: NoteRow[]) => NoteRow[]) => void;
  onTasks: (code: SubjectCode, ids: string[]) => void; // opens these tasks on the Subjects tab, ticked
  onStudy: (t: TestRow) => string; // starts the timer; says why not when it can't
  onStudyDeck: (deck: string) => void; // studies a test's deck in Flashcards
}

export default function Tests(p: Props) {
  const [editing, setEditing] = useState<TestRow | "new" | null>(null);
  const [fresh, setFresh] = useState<string | null>(null); // a test just made: its review and test start by themselves
  const [now] = useState(() => Date.now()); // the pane remounts on every visit, so this stays fresh
  const all = (p.tests || []).filter((t) => findSubject(p.subjects, t.subject));
  const open = p.openId ? all.find((t) => t.id === p.openId) || null : null;

  if (editing) {
    return (
      <TestEditor
        test={editing === "new" ? null : editing}
        {...p}
        onDone={(t, isNew) => {
          setEditing(null);
          if (t && isNew) setFresh(t.id);
          if (t) p.onOpen(t.id);
        }}
      />
    );
  }
  if (open) return <TestDetail key={open.id} test={open} now={now} fresh={fresh === open.id} {...p} onEdit={() => setEditing(open)} />;

  const upcoming = all.filter((t) => isUpcoming(t, now));
  const past = all.filter((t) => !isUpcoming(t, now)).reverse();
  const canMake = p.notionOk && p.subjects.length > 0;

  return (
    <section id="paneTests" style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <div className="outhead">
        <div>
          <h1>Tests</h1>
          <p className="note">Pick the theory a test covers from your Notebook and add photos. Opti writes a review of the essential info and methods, then a test with active recall and practice exercises.</p>
        </div>
        <button className="btn" type="button" disabled={!canMake} onClick={() => setEditing("new")}>New test</button>
      </div>

      {p.err && <div className="msg bad" role="alert">{p.err}</div>}
      {p.tests == null && !p.err && p.notionOk && <p className="note">Reading your tests from Notion…</p>}

      {p.tests != null && !all.length && (
        <div className="card learnbox welcome">
          <h2>Get ready for a test</h2>
          <ol className="steps">
            <li><b>Pick the theory</b> from your Notebook. It fills up by itself each time you finish a Solve task.</li>
            <li><b>Add photos</b> if you have them: the teacher&apos;s topic list, textbook pages, notes.</li>
            <li><b>Read the review</b> of the essential info and methods, then <b>take the test</b>: active recall first, then practice exercises.</li>
          </ol>
          <button className="btn" type="button" style={{ alignSelf: "flex-start" }} disabled={!canMake} onClick={() => setEditing("new")}>New test</button>
          {!canMake && <p className="note">{p.notionOk ? "Add a subject first." : "Tests need Notion."}</p>}
        </div>
      )}

      {upcoming.length > 0 && (
        <div className="testgrid">
          {upcoming.map((t) => <TestCard key={t.id} t={t} now={now} {...p} />)}
        </div>
      )}

      {past.length > 0 && (
        <div className="card">
          <h2>Past tests</h2>
          <ul className="dlist">
            {past.map((t) => (
              <li key={t.id}>
                <span className="swatch" style={{ background: findSubject(p.subjects, t.subject)?.color }} />
                <span className="txt">
                  <b>{t.subject} · {t.name}</b>
                  <small>{[testDate(t), t.grade ? "Grade " + t.grade : t.status === "Done" ? "Done" : "No grade yet"].filter(Boolean).join(" · ")}</small>
                </span>
                <button className="btn ghost sm" type="button" onClick={() => p.onOpen(t.id)}>Open</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function TestCard({ t, now, subjects, tasks, notes, sessions, onOpen }: Props & { t: TestRow; now: number }) {
  const s = findSubject(subjects, t.subject);
  const sc = recallScore(t.id);
  const r = readiness(t, tasks, notes, sessions, sc);
  const d = daysUntil(t, now);
  const k = deckInfo(t, now);
  const theory = (notes || []).filter((n) => t.noteIds.includes(n.id) && THEORY_KINDS.includes(n.kind)).length;
  return (
    <button type="button" className="testcard" style={{ "--subj": s?.color } as React.CSSProperties} onClick={() => onOpen(t.id)}>
      <span className="code">{t.subject}</span>
      <b className="name">{t.name}</b>
      <span className={"when" + (d != null && d <= 2 ? " soon" : "")}>{whenText(d)}{t.date ? " · " + testDate(t) : ""}</span>
      <span className="prog" role="img" aria-label={`${r.pct}% ready`}><span style={{ width: r.pct + "%" }} /></span>
      <span className="st">{[`${r.pct}% ready`, r.total ? `${r.done}/${r.total} tasks done` : "", theory ? `${theory} theory ${theory === 1 ? "note" : "notes"}` : "", sc ? `recall ${sc.known}/${sc.total}` : ""].filter(Boolean).join(" · ")}{k.todo ? ` · ${k.todo} ${k.todo === 1 ? "card" : "cards"} to study` : ""}</span>
    </button>
  );
}

// ---------- making or changing a test ----------

const KIND_NAME: Partial<Record<NoteKind, string>> = { theory: "Theory", formulas: "Formulas", conspect: "Conspect" };
const MAX_PHOTOS = 6;

// Photos for a test: chosen, pasted with Ctrl+V or dropped. Shrunk in the browser first.
function usePhotoPicker(room: number) {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [reading, setReading] = useState(0);
  const [err, setErr] = useState("");
  const left = room - photos.length;
  async function take(files: File[]) {
    setErr("");
    const imgs = files.filter((f) => f.type.startsWith("image/"));
    if (files.length && !imgs.length) return setErr("Only photos can be added here.");
    if (imgs.length > left) setErr(`Up to ${MAX_PHOTOS} photos per test. Only the first ${Math.max(0, left)} were added.`);
    const use = imgs.slice(0, Math.max(0, left));
    if (!use.length) return;
    setReading((n) => n + use.length);
    const out: Photo[] = [];
    for (const f of use) {
      try { out.push(await readPhoto(f)); } catch (e) { setErr(photoError(e)); }
    }
    setReading((n) => n - use.length);
    if (out.length) setPhotos((cur) => cur.concat(out).slice(0, room));
  }
  const takeRef = useRef(take);
  useEffect(() => { takeRef.current = take; });
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files || []);
      if (files.some((f) => f.type.startsWith("image/"))) { e.preventDefault(); void takeRef.current(files); }
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, []);
  return { photos, setPhotos, reading, err, left, take };
}

function TestEditor({ test, subjects, notes, onTests, onDone }: Props & { test: TestRow | null; onDone: (t: TestRow | null, fresh?: boolean) => void }) {
  const theoryOf = (code: string) => (notes || []).filter((n) => n.subject === code && THEORY_KINDS.includes(n.kind));
  const withTheory = subjects.filter((s) => theoryOf(s.code).length);
  const [code, setCode] = useState<SubjectCode>(test?.subject || withTheory[0]?.code || subjects[0]?.code || "");
  const [name, setName] = useState(test?.name || "");
  const [date, setDate] = useState(test?.date || "");
  const [picked, setPicked] = useState<string[]>(() => (test ? test.noteIds.filter((id) => (notes || []).some((n) => n.id === id && THEORY_KINDS.includes(n.kind))) : []));
  const [q, setQ] = useState("");
  const [had, setHad] = useState<TestPhoto[] | null>(test ? null : []); // photos already on the test
  const [saving, setSaving] = useState("");
  const [err, setErr] = useState("");
  const [drag, setDrag] = useState(false);
  const pickRef = useRef<HTMLInputElement>(null);
  const pics = usePhotoPicker(MAX_PHOTOS - (had?.length || 0));

  useEffect(() => {
    if (!test) return;
    getJson("/api/tests/" + test.id + "/photos").then((j) => setHad(j.photos as TestPhoto[])).catch(() => setHad([]));
  }, [test]);

  const s = findSubject(subjects, code);
  const list = theoryOf(code);
  const ql = q.trim().toLowerCase();
  const shown = list.filter((n) => !ql || n.title.toLowerCase().includes(ql));
  const mine = picked.filter((id) => list.some((n) => n.id === id));
  const toggle = (id: string) => setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : cur.concat(id)));

  async function dropHad(id: string) {
    if (!test) return;
    try {
      const j = await postJson("/api/tests/" + test.id + "/photos", { id }, "DELETE");
      setHad(j.photos as TestPhoto[]);
    } catch (e) {
      setErr((e as Error).message || "Removing the photo failed. Try again.");
    }
  }

  async function save() {
    if (!s || saving || pics.reading) return;
    if (!name.trim()) return setErr("Give the test a name, e.g. Kontrolinis: funkcijos.");
    if (!mine.length && !pics.photos.length && !had?.length && !test?.taskIds.length) return setErr("Pick some theory from your Notebook or add a photo, so Opti knows what the test covers.");
    setSaving("Saving the test…");
    setErr("");
    try {
      // Theory picked here replaces the test's theory; its review, test and flashcards stay.
      const others = (test?.noteIds || []).filter((id) => !(notes || []).some((n) => n.id === id && THEORY_KINDS.includes(n.kind)));
      const ordered = list.filter((n) => mine.includes(n.id));
      const body = {
        subject: code,
        name: name.trim(),
        date: date || null,
        noteIds: others.concat(ordered.map((n) => n.id)),
        ...(test?.taskIds.length ? {} : { topics: ordered.map((n) => n.title) }),
      };
      const j = test ? await postJson("/api/tests/" + test.id, body, "PATCH") : await postJson("/api/tests", body);
      const t = j.test as TestRow;
      onTests((cur) => (test ? cur.map((x) => (x.id === t.id ? t : x)) : cur.concat(t)));
      for (let i = 0; i < pics.photos.length; i++) {
        setSaving(`Adding photo ${i + 1} of ${pics.photos.length} to Notion…`);
        const ph = pics.photos[i];
        await postJson("/api/tests/" + t.id + "/photos", { data: ph.data, mediaType: ph.mediaType });
      }
      onDone(t, !test);
    } catch (e) {
      setErr((e as Error).message || "Saving failed. Try again.");
      setSaving("");
    }
  }

  return (
    <section
      style={{ display: "flex", flexDirection: "column", gap: 20 }}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDrag(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false); }}
      onDrop={(e) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); setDrag(false); void pics.take(Array.from(e.dataTransfer.files)); }}
    >
      <div className="outhead">
        <div>
          <h1>{test ? "Edit test" : "New test"}</h1>
          <p className="note">Pick the theory the test covers from your Notebook and add photos (the teacher&apos;s topic list, textbook pages, notes). Opti writes a review of the essential info and methods, then a test to prepare with.</p>
        </div>
        <button className="btn ghost sm" type="button" disabled={!!saving} onClick={() => onDone(null)}>Cancel</button>
      </div>

      <div className="card">
        {!test && (
          <div className="chiprow" role="group" aria-label="Subject">
            {subjects.map((x) => (
              <button key={x.code} type="button" className="fchip" aria-pressed={x.code === code} onClick={() => { setCode(x.code); setPicked([]); setQ(""); setErr(""); }}>
                <span className="swatch" style={{ background: x.color }} />{x.name} <span style={{ fontWeight: 400 }}>{theoryOf(x.code).length}</span>
              </button>
            ))}
          </div>
        )}
        <div className="sedrow">
          <div className="sedfield" style={{ flex: "2 1 260px" }}>
            <label className="lbl" htmlFor="testName">Name</label>
            <input className="field" id="testName" autoComplete="off" maxLength={120} placeholder="e.g. Kontrolinis: funkcijos" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="sedfield" style={{ flex: "1 1 180px" }}>
            <label className="lbl" htmlFor="testDate">Date</label>
            <input className="field" id="testDate" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
        </div>
      </div>

      <div className="card">
        <div className="outhead">
          <div>
            <h2>Theory from your Notebook</h2>
            <p className="note">{list.length ? `${mine.length} of ${list.length} ${s?.code || ""} notes picked.` : `No ${s?.name || ""} theory in your Notebook yet. Finish a Solve task or use Add material on the Notebook tab, or just add photos below.`}</p>
          </div>
          {list.length > 1 && (
            <div className="actions">
              <button className="linkbtn" type="button" onClick={() => setPicked(mine.length === list.length ? [] : list.map((n) => n.id))}>{mine.length === list.length ? "Untick all" : "Tick all"}</button>
            </div>
          )}
        </div>
        {list.length > 8 && (
          <input className="field" type="search" aria-label="Search theory" placeholder="Search, e.g. progresija" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 420 }} />
        )}
        {list.length > 0 && (
          <ul className="tasklist" aria-label="Theory">
            {shown.map((n) => {
              const on = mine.includes(n.id);
              return (
                <li key={n.id} className={on ? "on" : ""}>
                  <label>
                    <input type="checkbox" checked={on} onChange={() => toggle(n.id)} />
                    <span className="tname">{n.title}</span>
                  </label>
                  <span className="note" style={{ flex: "none", fontSize: 12 }}>{KIND_NAME[n.kind]} · {shortDate(n.created)}</span>
                </li>
              );
            })}
            {!shown.length && <li><span className="note" style={{ padding: "10px 0" }}>No theory matches.</span></li>}
          </ul>
        )}
      </div>

      <div className={"card" + (drag ? " dropon" : "")}>
        <div className="outhead">
          <div>
            <h2>Photos <span className="segsub">(optional)</span></h2>
            <p className="note">The teacher&apos;s list of topics, textbook pages, class notes or an old test. Choose, paste with Ctrl+V or drop them here. Up to {MAX_PHOTOS}.</p>
          </div>
          <button className="btn ghost sm" type="button" disabled={pics.left <= 0 || had == null} onClick={() => pickRef.current?.click()}>Add photos</button>
        </div>
        <input ref={pickRef} type="file" accept="image/*" multiple hidden onChange={(e) => { void pics.take(Array.from(e.target.files || [])); e.target.value = ""; }} />
        {pics.err && <div className="msg warn" role="status">{pics.err}</div>}
        {((had?.length || 0) > 0 || pics.photos.length > 0 || pics.reading > 0) && (
          <ul className="thumbs" aria-label="Photos for the test">
            {(had || []).map((ph, i) => (
              <li key={ph.id}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={ph.url} alt={`Saved photo ${i + 1}`} />
                <button type="button" aria-label={`Remove saved photo ${i + 1}`} disabled={!!saving} onClick={() => dropHad(ph.id)}>×</button>
              </li>
            ))}
            {pics.photos.map((ph, i) => (
              <li key={i}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={ph.preview} alt={`New photo ${i + 1}`} />
                <button type="button" aria-label={`Remove new photo ${i + 1}`} disabled={!!saving} onClick={() => pics.setPhotos((cur) => cur.filter((_, k) => k !== i))}>×</button>
              </li>
            ))}
            {pics.reading > 0 && <li className="loading" aria-label="Opening photo"><span className="spin" aria-hidden="true" /></li>}
          </ul>
        )}
      </div>

      <div className="testbar">
        <span className="note">{saving || [mine.length ? `${mine.length} theory ${mine.length === 1 ? "note" : "notes"}` : "", (had?.length || 0) + pics.photos.length ? `${(had?.length || 0) + pics.photos.length} ${(had?.length || 0) + pics.photos.length === 1 ? "photo" : "photos"}` : ""].filter(Boolean).join(" and ") || "Nothing picked yet."}</span>
        {err && <span className="msg bad" role="alert">{err}</span>}
        <button className="btn" type="button" disabled={!!saving || !s || pics.reading > 0} onClick={save}>{saving ? "Saving…" : test ? "Save test" : "Make review and test"}</button>
      </div>
    </section>
  );
}

// ---------- one test: readiness, review, the test itself, flashcards ----------

// Active recall: answer from memory, then check and say honestly whether you knew it.
function RecallRun({ list, onDone }: { list: RecallQ[]; onDone: (known: number, total: number) => void }) {
  const [order, setOrder] = useState(() => list.map((_, i) => i));
  const [at, setAt] = useState(0);
  const [shown, setShown] = useState(false);
  const [missed, setMissed] = useState<number[]>([]);
  const [known, setKnown] = useState(0);
  const [all, setAll] = useState(false);
  const done = at >= order.length;
  const full = order.length === list.length; // a full pass, not just the missed ones again

  function mark(ok: boolean) {
    const i = order[at];
    const k = known + +ok;
    const m = ok ? missed : missed.concat(i);
    setKnown(k);
    setMissed(m);
    setShown(false);
    setAt(at + 1);
    if (at + 1 >= order.length && full) onDone(k, order.length);
  }
  function again(which: number[]) {
    setOrder(which);
    setAt(0);
    setKnown(0);
    setMissed([]);
    setShown(false);
  }

  if (all) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <button className="linkbtn" type="button" style={{ alignSelf: "flex-start", paddingLeft: 0 }} onClick={() => setAll(false)}>← Back to one at a time</button>
        <ol className="recall-list printable">
          {list.map((x, i) => (
            <li key={i}>
              <details>
                <summary><Prose text={x.q} /></summary>
                <Prose text={x.a} />
              </details>
            </li>
          ))}
        </ol>
      </div>
    );
  }

  if (done) {
    return (
      <div className="fc">
        <div className="lab ans">{full ? "Round done" : "Missed ones done"}</div>
        <p style={{ font: "700 26px var(--display)", margin: 0 }}>You knew {known} of {order.length}</p>
        <p className="note">{missed.length ? "Go over the ones you missed again until they stick." : "Everything known. Try the exercises next."}</p>
        <div className="actions" style={{ justifyContent: "center" }}>
          {missed.length > 0 && <button className="btn" type="button" onClick={() => again(missed)}>Again: the {missed.length} missed</button>}
          <button className="btn ghost" type="button" onClick={() => again(list.map((_, i) => i))}>Start over</button>
        </div>
      </div>
    );
  }

  const x = list[order[at]];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="fc">
        <div className={"lab" + (shown ? " ans" : "")}>{shown ? "Answer" : "Answer it from memory, then check"}</div>
        <Prose text={x.q} />
        {shown && <div className="recall-a"><Prose text={x.a} /></div>}
      </div>
      <div className="fcrow">
        <span className="count">{at + 1} / {order.length}{known ? ` · ${known} known` : ""}</span>
        <div className="actions">
          {!shown ? (
            <button className="btn" type="button" onClick={() => setShown(true)}>Show answer</button>
          ) : (
            <>
              <button className="btn ghost" type="button" onClick={() => mark(false)}>Not yet</button>
              <button className="btn" type="button" onClick={() => mark(true)}>I knew it</button>
            </>
          )}
        </div>
      </div>
      <button className="linkbtn" type="button" style={{ alignSelf: "flex-start", paddingLeft: 0 }} onClick={() => setAll(true)}>See all questions as a list</button>
    </div>
  );
}

// Practice exercises like the real test; each solution opens on its own.
function Exercises({ list, en }: { list: PracticeEx[]; en: boolean }) {
  const [open, setOpen] = useState<number[]>([]);
  const total = list.reduce((a, x) => a + x.points, 0);
  const allOpen = open.length === list.length;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="fcrow">
        <span className="note">{list.length} exercises · {total} {en ? "points" : "taškų"}. Solve them on paper first, then check.</span>
        <button className="btn ghost sm" type="button" onClick={() => setOpen(allOpen ? [] : list.map((_, i) => i))}>{allOpen ? "Hide all solutions" : "Show all solutions"}</button>
      </div>
      <ol className="exlist">
        {list.map((x, i) => {
          const on = open.includes(i);
          return (
            <li key={i} className="printable">
              <div className="exhead"><b>{i + 1}.</b> <span className="pill km">{x.points} {en ? (x.points === 1 ? "pt" : "pts") : "tšk."}</span></div>
              <Prose text={x.task} />
              {x.solution && (
                <>
                  <button className="linkbtn" type="button" style={{ alignSelf: "flex-start", paddingLeft: 0 }} aria-expanded={on} onClick={() => setOpen((c) => (on ? c.filter((k) => k !== i) : c.concat(i)))}>{on ? "Hide solution" : "Show solution"}</button>
                  {on && <div className="exsol"><Prose text={x.solution} /></div>}
                </>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function TestDetail(p: Props & { test: TestRow; now: number; fresh: boolean; onEdit: () => void }) {
  const { test, subjects, tasks, notes, sessions } = p;
  const s = findSubject(subjects, test.subject)!;
  const H = reviewHeads(s);
  const en = s.lang === "en";
  const [score, setScore] = useState(() => recallScore(test.id));
  const r = readiness(test, tasks, notes, sessions, score);
  const d = daysUntil(test, p.now);
  const outNote = (k: OutKind) => (notes || []).find((n) => test.noteIds.includes(n.id) && n.kind === k) || null;
  const pinnable = (notes || []).filter((n) => n.subject === test.subject && THEORY_KINDS.includes(n.kind) && !test.noteIds.includes(n.id));
  // The theory picked for the test, kept in the same Notes relation as its review.
  const pinned = (notes || []).filter((n) => test.noteIds.includes(n.id) && THEORY_KINDS.includes(n.kind));
  const firstView: View = outNote("mock") ? "mock" : outNote("review") ? "review" : outNote("cards") ? "cards" : pinned.length ? "theory" : "review";

  const [view, setView] = useState<View>(firstView);
  const [part, setPart] = useState<"recall" | "ex">("recall");
  const [out, setOut] = useState<{ review?: string; mock?: SelfTest | string; cards?: Card[] }>({});
  const [busy, setBusy] = useState<OutKind | "both" | null>(null);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState("");
  const [err, setErr] = useState("");
  const [ask, setAsk] = useState("");
  const [showAns, setShowAns] = useState(false);
  const [ci, setCi] = useState(0);
  const [flip, setFlip] = useState(false);
  const [grade, setGrade] = useState(test.grade);
  const [gradeMsg, setGradeMsg] = useState("");
  const [timerMsg, setTimerMsg] = useState("");
  const [delArmed, armDel] = useArmed();
  const [deleting, setDeleting] = useState(false);
  const [deck, setDeck] = useState(() => deckInfo(test, p.now));
  const [deckBusy, setDeckBusy] = useState(false);
  const [pinOpen, setPinOpen] = useState(false);
  const [pinBusy, setPinBusy] = useState(false);
  const [theoryMd, setTheoryMd] = useState<Record<string, string>>({});
  const [photos, setPhotos] = useState<TestPhoto[] | null>(null);
  const [photoMsg, setPhotoMsg] = useState("");
  const pickRef = useRef<HTMLInputElement>(null);
  const ctlRef = useRef<AbortController | null>(null);
  useEffect(() => () => ctlRef.current?.abort(), []);

  const kindOf = (v: View): OutKind | null => (v === "sheet" ? "review" : v === "theory" ? null : v);

  // The test's photos, read from its Notion page.
  useEffect(() => {
    let gone = false;
    getJson("/api/tests/" + test.id + "/photos").then((j) => { if (!gone) setPhotos(j.photos as TestPhoto[]); }).catch(() => { if (!gone) setPhotos([]); });
    return () => { gone = true; };
  }, [test.id]);

  // A review, test or flashcards saved earlier is read from the Notebook when shown.
  useEffect(() => {
    const k = kindOf(view);
    const n = k && outNote(k);
    if (!k || !n || out[k] || busy) return;
    let gone = false;
    (async () => {
      setLoading(true);
      try {
        await readPages([n.id], () => {});
        if (gone) return;
        const md = pageCache.get(n.id) || "";
        setOut((o) => ({ ...o, [k]: k === "cards" ? parseCards(md) : k === "mock" ? selfTestFromMd(md) || md : md }));
      } catch (e) {
        if (!gone) setErr((e as Error).message || "Couldn't read it from Notion. Try again.");
      } finally {
        if (!gone) setLoading(false);
      }
    })();
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, test.noteIds.join(), notes?.length]);

  // The picked theory is read from the Notebook when its view opens.
  const pinnedIds = pinned.map((n) => n.id).join();
  useEffect(() => {
    if (view !== "theory") return;
    const need = pinnedIds.split(",").filter((id) => id && !(id in theoryMd));
    if (!need.length) return;
    let gone = false;
    (async () => {
      setLoading(true);
      try {
        await readPages(need, () => {});
        if (!gone) setTheoryMd((m) => ({ ...m, ...Object.fromEntries(need.map((id) => [id, pageCache.get(id) || ""])) }));
      } catch (e) {
        if (!gone) setErr((e as Error).message || "Couldn't read it from Notion. Try again.");
      } finally {
        if (!gone) setLoading(false);
      }
    })();
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, pinnedIds]);

  // Adds a Notebook note to this test's theory, or takes it off.
  async function pinNote(id: string, on: boolean) {
    if (pinBusy || !id) return;
    setPinBusy(true);
    setErr("");
    try {
      const ids = on ? test.noteIds.concat(id) : test.noteIds.filter((x) => x !== id);
      const u = await postJson("/api/tests/" + test.id, { noteIds: ids }, "PATCH");
      p.onTests((cur) => cur.map((x) => (x.id === test.id ? (u.test as TestRow) : x)));
      setPinOpen(false);
    } catch (e) {
      setErr((e as Error).message || "Saving failed. Try again.");
    } finally {
      setPinBusy(false);
    }
  }

  async function addPhotos(files: File[]) {
    const room = MAX_PHOTOS - (photos?.length || 0);
    const imgs = files.filter((f) => f.type.startsWith("image/")).slice(0, Math.max(0, room));
    if (!imgs.length) return setPhotoMsg(room <= 0 ? `Up to ${MAX_PHOTOS} photos per test.` : "Only photos can be added here.");
    setPhotoMsg("Adding to Notion…");
    try {
      let list = photos;
      for (const f of imgs) {
        const ph = await readPhoto(f);
        list = (await postJson("/api/tests/" + test.id + "/photos", { data: ph.data, mediaType: ph.mediaType })).photos as TestPhoto[];
        setPhotos(list);
      }
      setPhotoMsg("Added. Make a new review to use them.");
    } catch (e) {
      setPhotoMsg(e instanceof UiError ? e.message : photoError(e));
    }
  }
  async function dropPhoto(id: string) {
    try {
      setPhotos((await postJson("/api/tests/" + test.id + "/photos", { id }, "DELETE")).photos as TestPhoto[]);
    } catch (e) {
      setPhotoMsg((e as Error).message || "Removing the photo failed. Try again.");
    }
  }

  // Everything the test is built from: the picked theory, the photos, and (older tests) homework.
  async function gather(): Promise<TestMaterial> {
    const rows = test.taskIds.map((id) => (tasks || []).find((t) => t.id === id)).filter((t): t is TaskRow => !!t).sort((a, b) => coursePos(a) - coursePos(b));
    const shots = photos ?? ((await getJson("/api/tests/" + test.id + "/photos").catch(() => ({ photos: [] }))).photos as TestPhoto[]);
    if (!rows.length && !pinned.length && !shots.length) throw new UiError("This test has nothing to work from yet. Press Edit and pick theory from your Notebook, or add photos.");
    const linked = (notes || []).filter((n) => n.taskId && test.taskIds.includes(n.taskId) && INPUT_KINDS.includes(n.kind) && !test.noteIds.includes(n.id));
    await readPages(pinned.map((n) => n.id).concat(rows.map((t) => t.id), linked.map((n) => n.id)), (done, all) => setStatus(`Reading your theory from Notion… ${done}/${all}`));
    const theory = pinned.map((n) => `## ${n.title}\n${cap(pageCache.get(n.id) || "", 8000)}`).join("\n\n");
    const tasksMd = rows.map((t) => `## ${taskLabel(t)}\n${pageCache.get(t.id) || ""}`).join("\n\n");
    const notesMd = linked.map((n) => `## ${INPUT_NAME[n.kind]} · ${n.title}\n${cap(pageCache.get(n.id) || "", n.kind === "solution" ? 3500 : 6000)}`).join("\n\n");
    return { name: test.name, topics: test.topics, theory, photos: Math.min(shots.length, MAX_PHOTOS), tasks: tasksMd, notes: notesMd, weak: rows.filter((t) => t.status !== "Done").map((t) => taskLabel(t)) };
  }

  // Saves what was made to the Notebook, linked to the test; it replaces the one made before.
  // Returns the test as Notion has it now, so a next save builds on it.
  async function keep(kind: OutKind, body: { md?: string; cards?: Card[] }, cur: TestRow = test) {
    setStatus("Saving to your Notebook in Notion…");
    const j = await postJson("/api/notes", { subject: s.code, kind, title: `${test.name} · ${OUT_TITLE[kind]}`, taskId: test.taskIds[0] || null, ...body });
    const note = j.note as NoteRow;
    if (body.md) pageCache.set(note.id, body.md);
    p.onNotes((c) => [note, ...c]);
    const old = cur.noteIds.filter((id) => (notes || []).find((n) => n.id === id)?.kind === kind);
    const u = await postJson("/api/tests/" + test.id, { noteIds: cur.noteIds.filter((id) => !old.includes(id)).concat(note.id) }, "PATCH");
    p.onTests((c) => c.map((x) => (x.id === test.id ? (u.test as TestRow) : x)));
    for (const id of old) getJson("/api/notes/" + id, { method: "DELETE" }).then(() => p.onNotes((c) => c.filter((n) => n.id !== id))).catch(() => {});
    return u.test as TestRow;
  }

  // The review, streamed. Returns its text and the test after saving, or null.
  async function writeReview(m: TestMaterial, ctl: AbortController) {
    setView("review");
    setOut((o) => ({ ...o, review: "" }));
    setStatus("Writing your review: the essential info and methods… this can take a minute or two.");
    let text = "";
    const paint = painter(() => setOut((o) => ({ ...o, review: text })));
    const res = await readStream({ prompt: reviewPrompt(s, m, ask.trim()), effort: "medium", ...(m.photos ? { pagePhotos: [test.id] } : {}) }, ctl.signal, (t) => { text = t; paint.schedule(); });
    paint.stop();
    if (res.text != null) setOut((o) => ({ ...o, review: res.text! }));
    if (res.err) setErr(res.err);
    if (!res.text) return null;
    return { review: res.text, test: await keep("review", { md: res.text }) };
  }

  // The test: active recall, then exercises, built on the review.
  async function writeTest(m: TestMaterial, review: string, cur: TestRow = test) {
    setView("mock");
    setPart("recall");
    setStatus("Making your test: active recall questions and practice exercises…");
    const j = await postJson("/api/claude/json", { kind: "selftest", prompt: selfTestPrompt(s, m, review, ask.trim()) });
    const t = cleanSelfTest(j.data);
    if (!t) throw new UiError("Claude couldn't make a test this time. Try again.");
    setOut((o) => ({ ...o, mock: t }));
    await keep("mock", { md: selfTestToMd(t, en ? "en" : "lt") }, cur);
  }

  async function run(kind: "review" | "mock" | "both") {
    if (busy) return;
    const ctl = new AbortController();
    ctlRef.current = ctl;
    setBusy(kind);
    setErr("");
    setShowAns(false);
    try {
      const m = await gather();
      if (kind === "review") {
        await writeReview(m, ctl);
        return;
      }
      // The test builds on the review: the one on screen, the saved one, or a new one first.
      let review = kind === "mock" ? out.review || "" : "";
      let cur = test;
      const n = outNote("review");
      if (kind === "mock" && !review && n) {
        await readPages([n.id], () => {});
        review = pageCache.get(n.id) || "";
      }
      if (!review) {
        const w = await writeReview(m, ctl);
        if (!w) return;
        review = w.review;
        cur = w.test;
      }
      if (ctl.signal.aborted) return;
      await writeTest(m, review, cur);
    } catch (e) {
      if ((e as Error).name !== "AbortError") setErr(e instanceof UiError ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy(null);
      setStatus("");
    }
  }
  function makeBoth() {
    return run("both");
  }

  // A test just made: its review and then its test are written straight away (once).
  const started = useRef(false);
  useEffect(() => {
    if (!p.fresh || started.current || !p.claudeOk) return;
    // Started a moment later, so React's mount check in development doesn't stop it.
    const t = setTimeout(() => { started.current = true; void makeBoth(); }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.fresh]);

  async function makeCards() {
    if (busy) return;
    setBusy("cards");
    setErr("");
    setView("cards");
    try {
      const m = await gather();
      setStatus("Making flashcards from every topic…");
      const j = await postJson("/api/claude/json", { kind: "cards", prompt: testCardsPrompt(s, m), ...(m.photos ? { pagePhotos: [test.id] } : {}) });
      const cards: Card[] = (Array.isArray(j.data?.cards) ? j.data.cards : []).filter((c: Card) => c && c.q && c.a);
      if (!cards.length) throw new UiError("Claude couldn't make cards from this. Try again.");
      setOut((o) => ({ ...o, cards }));
      setCi(0);
      setFlip(false);
      await keep("cards", { cards });
      setStatus("Putting them in the test's deck…");
      const e = await toDeck(test, cards);
      setDeck(deckInfo(test));
      if (e) setErr("The flashcards are in your Notebook, but not in the deck yet: " + e);
    } catch (e) {
      setErr(e instanceof UiError ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy(null);
      setStatus("");
    }
  }

  // Flashcards made before tests had decks: read them from the Notebook and add them.
  async function fillDeck() {
    if (deckBusy) return;
    setDeckBusy(true);
    setErr("");
    try {
      let list = out.cards;
      const n = outNote("cards");
      if (!list && n) {
        await readPages([n.id], () => {});
        list = parseCards(pageCache.get(n.id) || "");
      }
      if (!list?.length) throw new UiError("Couldn't read these flashcards from Notion. Try again.");
      const e = await toDeck(test, list);
      if (e) setErr(e);
      setDeck(deckInfo(test));
    } catch (e) {
      setErr(e instanceof UiError ? e.message : "Something went wrong. Try again.");
    } finally {
      setDeckBusy(false);
    }
  }

  async function saveGrade(done: boolean) {
    setGradeMsg("Saving…");
    try {
      const u = await postJson("/api/tests/" + test.id, { grade: grade.trim(), ...(done ? { status: "Done" } : {}) }, "PATCH");
      p.onTests((cur) => cur.map((x) => (x.id === test.id ? (u.test as TestRow) : x)));
      setGradeMsg(done ? "Saved. Well done for getting through it." : "Saved.");
    } catch (e) {
      setGradeMsg((e as Error).message || "Saving failed. Try again.");
    }
  }

  async function del() {
    if (!delArmed) return armDel();
    setDeleting(true);
    try {
      await getJson("/api/tests/" + test.id, { method: "DELETE" });
      p.onTests((cur) => cur.filter((x) => x.id !== test.id));
      p.onOpen(null);
    } catch (e) {
      setErr((e as Error).message || "Deleting failed. Try again.");
      setDeleting(false);
    }
  }

  const k = kindOf(view);
  const review = out.review || "";
  const mock = out.mock;
  const theoryShown = pinned.map((n) => (n.id in theoryMd ? `## ${n.title}\n\n${theoryMd[n.id]}` : "")).filter(Boolean).join("\n\n");
  const oldMock = typeof mock === "string" ? mock : ""; // a practice test from before, as written
  const shownMd = view === "sheet" ? sectionOf(review, H.sheet) : view === "review" ? review : view === "mock" ? oldMock : "";
  const ansAt = view === "mock" && oldMock ? oldMock.search(new RegExp(`^##\\s+${H.ans}`, "m")) : -1;
  const card = out.cards?.[ci];
  const isPast = d != null && d <= 0;
  const timing = p.activeTestId === test.id;
  const working = !!busy;
  const views: [View, string, boolean][] = [
    ["review", "Review", !!(outNote("review") || out.review || busy === "review" || busy === "both")],
    ["sheet", H.sheet, !!(outNote("review") || out.review)],
    ["mock", "Test", !!(outNote("mock") || out.mock || busy === "mock" || busy === "both")],
    ["cards", "Flashcards", !!(outNote("cards") || out.cards || busy === "cards")],
    ["theory", "Theory", pinned.length > 0],
  ];
  const shownViews = views.filter((v) => v[2]);
  const st = mock && typeof mock !== "string" ? mock : null;

  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <div>
        <button className="linkbtn" type="button" style={{ paddingLeft: 0 }} onClick={() => p.onOpen(null)}>← All tests</button>
        <div className="outhead">
          <div>
            <h1><span className="swatch" style={{ background: s.color, display: "inline-block", marginRight: 10, verticalAlign: "middle" }} />{test.subject} · {test.name}</h1>
            <p className={"note" + (d != null && d >= 0 && d <= 2 && test.status !== "Done" ? " soonnote" : "")}>
              {[test.status === "Done" ? "Done" + (test.grade ? ` · grade ${test.grade}` : "") : whenText(d), testDate(test)].filter(Boolean).join(" · ")}
            </p>
          </div>
          <div className="actions">
            <button className="btn ghost sm" type="button" disabled={working} onClick={p.onEdit}>Edit</button>
            <a className="btn ghost sm" href={test.url} target="_blank" rel="noreferrer" style={{ textDecoration: "none" }}>Notion</a>
            <button className="linkbtn danger" type="button" disabled={deleting} onClick={del}>{deleting ? "Deleting…" : delArmed ? "Tap again to delete" : "Delete"}</button>
          </div>
        </div>
      </div>

      <div className="dashgrid">
        <div className="card">
          <div className="outhead">
            <h2>How ready you are</h2>
            <span className="readypct">{r.pct}%</span>
          </div>
          <div className="goalbar"><div style={{ width: r.pct + "%" }} /></div>
          <ul className="checks">
            <li className={r.review ? "ok" : ""}>
              <span className="ck" aria-hidden="true" />
              <span className="txt"><b>Review</b><small>{r.review ? "The essential info and methods, saved in your Notebook. Read it first." : "The essential info and methods of everything the test covers."}</small></span>
            </li>
            <li className={score && score.total && score.known / score.total >= 0.8 ? "ok" : ""}>
              <span className="ck" aria-hidden="true" />
              <span className="txt"><b>Active recall</b><small>{score ? `Last time you knew ${score.known} of ${score.total} (${shortDate(score.at)}). Go again until you know 80%.` : r.mock ? "Answer each question from memory, then check." : "Questions you answer from memory, made after the review."}</small></span>
              {st && st.recall.length > 0 && <button className="btn ghost sm" type="button" onClick={() => { setView("mock"); setPart("recall"); }}>Go</button>}
            </li>
            <li className={r.mock ? "ok" : ""}>
              <span className="ck" aria-hidden="true" />
              <span className="txt"><b>Exercises</b><small>{r.mock ? "Solve them on paper, then open the solutions." : "Tasks like the real test, with solutions."}</small></span>
              {st && st.exercises.length > 0 && <button className="btn ghost sm" type="button" onClick={() => { setView("mock"); setPart("ex"); }}>Go</button>}
            </li>
            <li className={r.cards ? "ok" : ""}>
              <span className="ck" aria-hidden="true" />
              <span className="txt"><b>Flashcards</b><small>{deck.total ? `${deck.total} in the ${deck.deck} deck · ${deck.todo ? deck.todo + " to study today" : "nothing due today"}` : r.cards ? "Made. Put them in a deck to study them a little every day." : "Optional: quick cards for every formula and rule, studied a little every day."}</small></span>
              {deck.total > 0 ? (
                <button className={"btn sm" + (deck.todo ? "" : " ghost")} type="button" onClick={() => p.onStudyDeck(deck.deck)}>{deck.todo ? "Study deck" : "Open deck"}</button>
              ) : r.cards && (
                <button className="btn ghost sm" type="button" disabled={deckBusy || !p.notionOk} onClick={fillDeck}>{deckBusy ? "Adding…" : "Put in deck"}</button>
              )}
            </li>
            {r.total > 0 && (
              <li className={!r.open.length ? "ok" : ""}>
                <span className="ck" aria-hidden="true" />
                <span className="txt"><b>Homework</b><small>{r.done} of {r.total} tasks done</small></span>
                {r.open.length > 0 && <button className="btn ghost sm" type="button" onClick={() => p.onTasks(test.subject, r.open.map((t) => t.id).slice(-6))}>Solve the rest</button>}
              </li>
            )}
            <li className={r.ms >= STUDY_GOAL_MS ? "ok" : ""}>
              <span className="ck" aria-hidden="true" />
              <span className="txt"><b>Study time</b><small>{dur(r.ms)} of {dur(STUDY_GOAL_MS)}.</small></span>
              <button className="btn ghost sm" type="button" disabled={timing} onClick={() => setTimerMsg(p.onStudy(test))}>{timing ? "Timing…" : "Start timer"}</button>
            </li>
          </ul>
          {timerMsg && <div className="msg warn" role="status">{timerMsg}</div>}
        </div>

        <div className="card">
          <h2>What the test is built from</h2>
          <div>
            <span className="lbl">Theory from your Notebook</span>
            <span className="pinlist">
              {pinned.map((n) => (
                <span key={n.id} className="fchip pinchip">
                  <button type="button" className="linkbtn" title="Show this theory" onClick={() => { setView("theory"); setShowAns(false); }}>{n.title}</button>
                  <button type="button" className="ib" aria-label={`Take ${n.title} off this test`} title="Take off" disabled={pinBusy || working} onClick={() => pinNote(n.id, false)}>×</button>
                </span>
              ))}
              {!pinOpen && <button className="fchip" type="button" disabled={!p.notionOk || working} onClick={() => setPinOpen(true)}>+ Add theory</button>}
            </span>
            {pinOpen && (
              <span className="taskrow" style={{ marginTop: 8 }}>
                {pinnable.length ? (
                  <select className="field" aria-label="Theory to add" defaultValue="" disabled={pinBusy} onChange={(e) => pinNote(e.target.value, true)}>
                    <option value="" disabled>Pick {test.subject} theory from the Notebook…</option>
                    {pinnable.map((n) => <option key={n.id} value={n.id}>{n.title}</option>)}
                  </select>
                ) : (
                  <small className="note">No more {test.subject} theory in the Notebook. It fills up as you finish Solve tasks.</small>
                )}
                <button className="btn ghost sm" type="button" disabled={pinBusy} onClick={() => setPinOpen(false)}>{pinBusy ? "Saving…" : "Cancel"}</button>
              </span>
            )}
          </div>
          <div>
            <span className="lbl">Photos</span>
            <input ref={pickRef} type="file" accept="image/*" multiple hidden onChange={(e) => { void addPhotos(Array.from(e.target.files || [])); e.target.value = ""; }} />
            {photos == null ? <p className="note">Reading photos from Notion…</p> : (
              <ul className="thumbs" aria-label="Photos for the test">
                {photos.map((ph, i) => (
                  <li key={ph.id}>
                    <a href={ph.url} target="_blank" rel="noreferrer">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={ph.url} alt={`Photo ${i + 1}`} />
                    </a>
                    <button type="button" aria-label={`Remove photo ${i + 1}`} disabled={working} onClick={() => dropPhoto(ph.id)}>×</button>
                  </li>
                ))}
                {photos.length < MAX_PHOTOS && (
                  <li className="addthumb"><button type="button" aria-label="Add photos" title="Add photos" disabled={working || !p.notionOk} onClick={() => pickRef.current?.click()}>+</button></li>
                )}
              </ul>
            )}
            {photoMsg && <p className="note">{photoMsg}</p>}
          </div>
          {test.taskIds.length > 0 && (
            <details className="hwlist">
              <summary>Homework in this test</summary>
              <ul className="tasklist">
                {test.taskIds.map((id) => (tasks || []).find((t) => t.id === id)).filter((t): t is TaskRow => !!t).map((t) => (
                  <li key={t.id} className={t.status === "Done" ? "isdone" : ""}>
                    <span className="tname" style={{ flex: 1, padding: "10px 0" }}>{taskLabel(t)}</span>
                    {t.status !== "To do" && <span className={"pill " + (t.status === "Done" ? "done" : "nd")}>{t.status === "Done" ? "Done" : "Not finished"}</span>}
                    <a className="linkbtn" href={t.url} target="_blank" rel="noreferrer">Notion</a>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {(isPast || test.status === "Done") && (
            <div className="gradebox">
              <label className="lbl" htmlFor="grade">How did it go? Your grade</label>
              <div className="taskrow">
                <input className="field" id="grade" autoComplete="off" maxLength={40} placeholder="e.g. 9" value={grade} onChange={(e) => setGrade(e.target.value)} />
                <button className="btn sm" type="button" onClick={() => saveGrade(test.status !== "Done")}>{test.status === "Done" ? "Save" : "Mark as done"}</button>
              </div>
              {gradeMsg && <p className="note">{gradeMsg}</p>}
            </div>
          )}
        </div>
      </div>

      <div className="acts">
        {!r.review && !r.mock ? (
          <button className="act" type="button" disabled={working || !p.claudeOk} onClick={makeBoth}>
            <b>Review and test</b><small>First the essential info and methods, then a test with active recall and practice exercises</small>
          </button>
        ) : (
          <>
            <button className="act" type="button" disabled={working || !p.claudeOk} onClick={() => run("review")}>
              <b>New review</b><small>The essential info and methods again, with any theory or photos you added since</small>
            </button>
            <button className="act" type="button" disabled={working || !p.claudeOk} onClick={() => run("mock")}>
              <b>New test</b><small>Fresh active recall questions and practice exercises, built on the review</small>
            </button>
          </>
        )}
        <button className="act" type="button" disabled={working || !p.claudeOk} onClick={makeCards}>
          <b>{r.cards ? "New flashcards" : "Flashcards"}</b><small>15–30 cards on every formula, rule and method, added to this test&apos;s deck</small>
        </button>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <label className="lbl" htmlFor="testAsk">Anything to add? <span className="segsub">(optional, e.g. &quot;more on vectors&quot; or &quot;the teacher said no calculators&quot;)</span></label>
        <input className="field" id="testAsk" autoComplete="off" value={ask} onChange={(e) => setAsk(e.target.value)} />
      </div>

      {(shownViews.length > 0 || err || status) && (
        <div className="card" aria-live="polite">
          <div className="outhead">
            {shownViews.length > 0 ? (
              <div className="seg" role="group" aria-label="Show">
                {shownViews.map(([v, label]) => <button key={v} type="button" aria-pressed={view === v} onClick={() => { setView(v); setShowAns(false); }}>{label}</button>)}
              </div>
            ) : <h2>{busy && busy !== "both" ? OUT_TITLE[busy] : ""}</h2>}
            <div className="actions">
              {busy && busy !== "cards" && <button className="btn ghost sm" type="button" onClick={() => ctlRef.current?.abort()}>Stop</button>}
              {!busy && k && outNote(k) && <a className="btn ghost sm" href={outNote(k)!.url} target="_blank" rel="noreferrer" style={{ textDecoration: "none" }}>Open in Notion</a>}
              {!busy && (shownMd || (view === "mock" && st)) && <button className="btn ghost sm" type="button" onClick={() => window.print()}>Print</button>}
            </div>
          </div>
          {status && <div className="status"><span className="spin" aria-hidden="true" /><span>{status}</span></div>}
          {err && <div className="msg bad" role="alert">{err}</div>}
          {loading && !status && <p className="note">Loading from your Notebook…</p>}
          {k && outNote(k) && !busy && <p className="note">Made {shortDate(outNote(k)!.created)}.</p>}

          {view === "theory" ? (
            theoryShown && <div className="printable"><Prose text={theoryShown} /></div>
          ) : view === "cards" ? (
            card ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div className="fc">
                  <div className={"lab" + (flip ? " ans" : "")}>{flip ? "Answer" : "Question"}</div>
                  <Prose text={flip ? card.a : card.q} />
                </div>
                <div className="fcrow">
                  <button className="btn ghost" type="button" disabled={ci === 0} onClick={() => { setCi(ci - 1); setFlip(false); }}>Previous</button>
                  <span className="count">{ci + 1} / {out.cards!.length}</span>
                  <div className="actions">
                    <button className="btn" type="button" onClick={() => setFlip(!flip)}>{flip ? "Show question" : "Show answer"}</button>
                    <button className="btn ghost" type="button" disabled={ci === out.cards!.length - 1} onClick={() => { setCi(ci + 1); setFlip(false); }}>Next</button>
                  </div>
                </div>
              </div>
            ) : null
          ) : view === "mock" && st ? (
            <>
              <div className="seg" role="group" aria-label="Part of the test" style={{ alignSelf: "flex-start" }}>
                <button type="button" aria-pressed={part === "recall"} onClick={() => setPart("recall")}>Active recall <span className="segsub">{st.recall.length}</span></button>
                <button type="button" aria-pressed={part === "ex"} onClick={() => setPart("ex")}>Exercises <span className="segsub">{st.exercises.length}</span></button>
              </div>
              {part === "recall" ? (
                st.recall.length ? (
                  <RecallRun
                    key={outNote("mock")?.id || "new"}
                    list={st.recall}
                    onDone={(known, total) => {
                      const sc = { known, total, at: Date.now() };
                      saveRecallScore(test.id, sc);
                      setScore(sc);
                    }}
                  />
                ) : <p className="note">This test has no recall questions.</p>
              ) : st.exercises.length ? <Exercises list={st.exercises} en={en} /> : <p className="note">This test has no exercises.</p>}
            </>
          ) : view === "mock" && ansAt > 0 && !busy ? (
            <>
              <div className="printable"><Prose text={shownMd.slice(0, ansAt)} /></div>
              <button className="btn ghost" type="button" style={{ alignSelf: "flex-start" }} onClick={() => setShowAns(!showAns)}>{showAns ? "Hide answers" : "Show answers"}</button>
              {showAns && <Prose text={shownMd.slice(ansAt)} />}
            </>
          ) : shownMd ? (
            <div className="printable"><Prose text={shownMd} /></div>
          ) : view === "sheet" && review && !busy ? (
            <p className="note">This review has no separate sheet. Open Review to see everything.</p>
          ) : null}
        </div>
      )}
    </section>
  );
}
