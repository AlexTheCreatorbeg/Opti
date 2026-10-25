"use client";

import { useEffect, useRef, useState } from "react";
import { UiError, getJson, painter, postJson, readStream } from "@/lib/client";
import { mockTestPrompt, reviewHeads, reviewPrompt, sectionOf, testCardsPrompt, topicsPrompt, type TestMaterial } from "@/lib/prompts";
import { KEYS, lsGet, lsSet } from "@/lib/storage";
import { findSubject, type Subject, type SubjectCode } from "@/lib/subjects";
import { addCards, limitsFor, loadBuried, loadCache, loadDecks, loadLog, reviewsToday, saveCache, saveDecks } from "@/lib/cardSync";
import { deckCounts, inDeck } from "@/lib/srs";
import { STUDY_GOAL_MS, daysUntil, isUpcoming, mergeTopics, readiness, testDate, testDeck, whenText, type Topic } from "@/lib/tests";
import { dur, shortDate } from "@/lib/time";
import { THEORY_KINDS, type Card, type NoteKind, type NoteRow, type Session, type TaskRow, type TestRow } from "@/lib/types";
import Prose from "./Prose";
import { useArmed } from "./useArmed";

// Tests on the Revise tab (atsiskaitymai). A test is a set of homework topics with a date. Opti
// gathers everything the student did on them (the tasks in Notion and the Notebook notes
// linked to those tasks: formulas, full solutions, conspects, flashcards) and turns it
// into a review with all the theory and formulas, a practice test and flashcards. What it
// makes goes back to the Notebook, linked to the test, so nothing is made twice. Its
// flashcards also go into the test's own deck (testDeck), studied with spaced repetition
// next door in Flashcards.

type OutKind = "review" | "mock" | "cards";
type View = "review" | "sheet" | "mock" | "cards" | "theory"; // theory: the Notebook notes pinned to the test
const OUT_TITLE: Record<OutKind, string> = { review: "Review", mock: "Practice test", cards: "Flashcards" };
// Notebook notes that feed a review: what the student made while doing the homework.
const INPUT_KINDS: NoteKind[] = ["formulas", "solution", "conspect", "cards", "theory"];
const INPUT_NAME: Partial<Record<NoteKind, string>> = { formulas: "Formulas", solution: "Full solution", conspect: "Conspect", cards: "Flashcards", theory: "Theory" };
const MAX_TASKS = 60;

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

const loadTopics = () => lsGet<Record<string, Topic[]>>(KEYS.topics, {});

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
  const [now] = useState(() => Date.now()); // the pane remounts on every visit, so this stays fresh
  const all = (p.tests || []).filter((t) => findSubject(p.subjects, t.subject));
  const open = p.openId ? all.find((t) => t.id === p.openId) || null : null;

  if (editing) {
    return (
      <TestEditor
        test={editing === "new" ? null : editing}
        {...p}
        onDone={(t) => {
          setEditing(null);
          if (t) p.onOpen(t.id);
        }}
      />
    );
  }
  if (open) return <TestDetail key={open.id} test={open} now={now} {...p} onEdit={() => setEditing(open)} />;

  const upcoming = all.filter((t) => isUpcoming(t, now));
  const past = all.filter((t) => !isUpcoming(t, now)).reverse();
  const canMake = p.notionOk && !!p.tasks?.length;

  return (
    <section id="paneTests" style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <div className="outhead">
        <div>
          <h1>Tests</h1>
          <p className="note">Pick the homework topics a test covers. Opti gathers everything you did on them and writes the theory, every formula, a practice test and flashcards.</p>
        </div>
        <button className="btn" type="button" disabled={!canMake} onClick={() => setEditing("new")}>New test</button>
      </div>

      {p.err && <div className="msg bad" role="alert">{p.err}</div>}
      {p.tests == null && !p.err && p.notionOk && <p className="note">Reading your tests from Notion…</p>}

      {p.tests != null && !all.length && (
        <div className="card learnbox welcome">
          <h2>Get ready for a test</h2>
          <ol className="steps">
            <li><b>Pick the topics</b> from your homework. Opti groups your tasks into topics for you.</li>
            <li><b>Get a review</b> with all the theory and formulas, built from your tasks, solutions and notes.</li>
            <li><b>Practise</b> with a mock test and flashcards, then finish the homework you skipped.</li>
          </ol>
          <button className="btn" type="button" style={{ alignSelf: "flex-start" }} disabled={!canMake} onClick={() => setEditing("new")}>New test</button>
          {!canMake && <p className="note">{p.notionOk ? "Add some homework first: the topics come from it." : "Tests need Notion."}</p>}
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
  const r = readiness(t, tasks, notes, sessions);
  const d = daysUntil(t, now);
  const k = deckInfo(t, now);
  return (
    <button type="button" className="testcard" style={{ "--subj": s?.color } as React.CSSProperties} onClick={() => onOpen(t.id)}>
      <span className="code">{t.subject}</span>
      <b className="name">{t.name}</b>
      <span className={"when" + (d != null && d <= 2 ? " soon" : "")}>{whenText(d)}{t.date ? " · " + testDate(t) : ""}</span>
      <span className="prog" role="img" aria-label={`${r.pct}% ready`}><span style={{ width: r.pct + "%" }} /></span>
      <span className="st">{r.pct}% ready · {r.done}/{r.total} tasks done{t.topics.length ? ` · ${t.topics.length} ${t.topics.length === 1 ? "topic" : "topics"}` : ""}{k.todo ? ` · ${k.todo} ${k.todo === 1 ? "card" : "cards"} to study` : ""}</span>
    </button>
  );
}

// ---------- making or changing a test ----------

function TestEditor({ test, subjects, tasks, claudeOk, onTests, onDone }: Props & { test: TestRow | null; onDone: (t: TestRow | null) => void }) {
  const withHw = subjects.filter((s) => (tasks || []).some((t) => t.subject === s.code));
  const [code, setCode] = useState<SubjectCode>(test?.subject || withHw[0]?.code || "");
  const [name, setName] = useState(test?.name || "");
  const [date, setDate] = useState(test?.date || "");
  const [picked, setPicked] = useState<string[]>(test?.taskIds || []);
  const [saved, setSaved] = useState(loadTopics);
  const [grouping, setGrouping] = useState(false);
  const [groupErr, setGroupErr] = useState("");
  const [shown, setShown] = useState<string[]>([]); // topics opened to show their tasks
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const asked = useRef(new Set<string>());

  const s = findSubject(subjects, code);
  const list = (tasks || []).filter((t) => t.subject === code);
  const { topics, loose } = mergeTopics(saved[code], list);

  async function group() {
    if (!s || !list.length || grouping) return;
    setGrouping(true);
    setGroupErr("");
    try {
      const lines = list.map((t, i) => `${i + 1}. ${taskLabel(t)}`).join("\n");
      const j = await postJson("/api/claude/json", { kind: "topics", prompt: topicsPrompt(s, lines) });
      const seen = new Set<number>();
      const got: Topic[] = (Array.isArray(j.data?.topics) ? j.data.topics : [])
        .map((g: { name?: unknown; items?: unknown }) => ({
          name: String(g.name || "").trim().slice(0, 80),
          ids: (Array.isArray(g.items) ? g.items : [])
            .filter((i): i is number => Number.isInteger(i) && i >= 1 && i <= list.length && !seen.has(i) && !!seen.add(i))
            .map((i) => list[i - 1].id),
        }))
        .filter((g: Topic) => g.name && g.ids.length);
      if (!got.length) throw new UiError("Claude couldn't group these tasks. The tasks are shown by page instead.");
      const next = { ...loadTopics(), [code]: got };
      lsSet(KEYS.topics, next);
      setSaved(next);
    } catch (e) {
      setGroupErr(e instanceof UiError ? e.message : "Grouping failed. The tasks are shown by page instead.");
    } finally {
      setGrouping(false);
    }
  }

  // The first time a subject is opened here, Claude groups its homework into topics.
  useEffect(() => {
    if (!code || saved[code] || !claudeOk || asked.current.has(code)) return;
    asked.current.add(code);
    void group();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  const toggle = (ids: string[], on: boolean) => setPicked((cur) => (on ? [...new Set(cur.concat(ids))] : cur.filter((id) => !ids.includes(id))));
  const mine = picked.filter((id) => list.some((t) => t.id === id));
  const chosenTopics = topics.filter((g) => g.ids.some((id) => mine.includes(id))).map((g) => g.name.replace(/^New · /, ""));

  async function save() {
    if (!s || saving) return;
    if (!name.trim()) return setErr("Give the test a name, e.g. Kontrolinis: funkcijos.");
    if (mine.length > MAX_TASKS) return setErr(`Up to ${MAX_TASKS} tasks per test. Untick a few.`);
    setSaving(true);
    setErr("");
    try {
      const ordered = list.filter((t) => mine.includes(t.id)).map((t) => t.id);
      const body = { subject: code, name: name.trim(), date: date || null, topics: chosenTopics, taskIds: ordered };
      const j = test ? await postJson("/api/tests/" + test.id, body, "PATCH") : await postJson("/api/tests", body);
      const t = j.test as TestRow;
      onTests((cur) => (test ? cur.map((x) => (x.id === t.id ? t : x)) : cur.concat(t)));
      onDone(t);
    } catch (e) {
      setErr((e as Error).message || "Saving failed. Try again.");
      setSaving(false);
    }
  }

  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <div className="outhead">
        <div>
          <h1>{test ? "Edit test" : "New test"}</h1>
          <p className="note">Tick the topics the test covers. Every task, solution and note you have on them goes into the review.</p>
        </div>
        <button className="btn ghost sm" type="button" onClick={() => onDone(null)}>Cancel</button>
      </div>

      <div className="card">
        {!test && (
          <div className="chiprow" role="group" aria-label="Subject">
            {withHw.map((x) => (
              <button key={x.code} type="button" className="fchip" aria-pressed={x.code === code} onClick={() => { setCode(x.code); setPicked([]); setErr(""); setGroupErr(""); }}>
                <span className="swatch" style={{ background: x.color }} />{x.name}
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
            <h2>Topics in {s?.name || "this subject"}</h2>
            <p className="note">{grouping ? "Claude is grouping your homework into topics…" : saved[code] ? `${topics.length} topics from ${list.length} tasks.` : `${list.length} tasks, by textbook page.`}</p>
          </div>
          <div className="actions">
            {claudeOk && list.length > 0 && (
              <button className="btn ghost sm" type="button" disabled={grouping} onClick={group}>
                {grouping ? <><span className="spin" aria-hidden="true" /> Grouping…</> : saved[code] ? (loose ? `Regroup (${loose} new)` : "Regroup") : "Group into topics"}
              </button>
            )}
          </div>
        </div>
        {groupErr && <div className="msg warn" role="status">{groupErr}</div>}
        <ul className="topics">
          {topics.map((g) => {
            const on = g.ids.filter((id) => mine.includes(id)).length;
            const done = g.ids.filter((id) => list.find((t) => t.id === id)?.status === "Done").length;
            const isOpen = shown.includes(g.name);
            return (
              <li key={g.name} className={on ? "on" : ""}>
                <div className="tophead">
                  <label>
                    <input
                      type="checkbox"
                      checked={on === g.ids.length}
                      ref={(el) => { if (el) el.indeterminate = on > 0 && on < g.ids.length; }}
                      onChange={(e) => toggle(g.ids, e.target.checked)}
                    />
                    <span className="tname"><b>{g.name}</b><small>{g.ids.length} {g.ids.length === 1 ? "task" : "tasks"} · {done === g.ids.length ? "all done" : `${done} done`}{on && on < g.ids.length ? ` · ${on} ticked` : ""}</small></span>
                  </label>
                  <button className="linkbtn" type="button" aria-expanded={isOpen} onClick={() => setShown((c) => (isOpen ? c.filter((x) => x !== g.name) : c.concat(g.name)))}>{isOpen ? "Hide tasks" : "Tasks"}</button>
                </div>
                {isOpen && (
                  <ul className="tasklist">
                    {g.ids.map((id) => {
                      const t = list.find((x) => x.id === id)!;
                      const tick = mine.includes(id);
                      return (
                        <li key={id} className={(tick ? "on" : "") + (t.status === "Done" ? " isdone" : "")}>
                          <label>
                            <input type="checkbox" checked={tick} onChange={() => toggle([id], !tick)} />
                            <span className="tname">{taskLabel(t)}</span>
                          </label>
                          {t.status !== "To do" && <span className={"pill " + (t.status === "Done" ? "done" : "nd")}>{t.status === "Done" ? "Done" : "Not finished"}</span>}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
        {!list.length && <p className="note">No homework in this subject yet.</p>}
      </div>

      <div className="testbar">
        <span className="note">{mine.length ? `${chosenTopics.length} ${chosenTopics.length === 1 ? "topic" : "topics"}, ${mine.length} ${mine.length === 1 ? "task" : "tasks"} ticked.` : "Nothing ticked yet."}</span>
        {err && <span className="msg bad" role="alert">{err}</span>}
        <button className="btn" type="button" disabled={saving || !s} onClick={save}>{saving ? "Saving…" : test ? "Save test" : "Make test"}</button>
      </div>
    </section>
  );
}

// ---------- one test: readiness, review, practice test, flashcards ----------

function TestDetail(p: Props & { test: TestRow; now: number; onEdit: () => void }) {
  const { test, subjects, tasks, notes, sessions } = p;
  const s = findSubject(subjects, test.subject)!;
  const H = reviewHeads(s);
  const r = readiness(test, tasks, notes, sessions);
  const d = daysUntil(test, p.now);
  const outNote = (k: OutKind) => (notes || []).find((n) => test.noteIds.includes(n.id) && n.kind === k) || null;
  const pinnable = (notes || []).filter((n) => n.subject === test.subject && THEORY_KINDS.includes(n.kind) && !test.noteIds.includes(n.id));
  // Theory pinned from the Notebook, kept in the same Notes relation as the review.
  const pinned = (notes || []).filter((n) => test.noteIds.includes(n.id) && THEORY_KINDS.includes(n.kind));
  const firstView: View = outNote("review") ? "review" : outNote("mock") ? "mock" : outNote("cards") ? "cards" : pinned.length ? "theory" : "review";

  const [view, setView] = useState<View>(firstView);
  const [out, setOut] = useState<{ review?: string; mock?: string; cards?: Card[] }>({});
  const [busy, setBusy] = useState<OutKind | null>(null);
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
  const ctlRef = useRef<AbortController | null>(null);
  useEffect(() => () => ctlRef.current?.abort(), []);

  const kindOf = (v: View): OutKind | null => (v === "sheet" ? "review" : v === "theory" ? null : v);

  // A review, practice test or flashcards saved earlier is read from the Notebook when shown.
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
        setOut((o) => ({ ...o, [k]: k === "cards" ? parseCards(md) : md }));
      } catch (e) {
        if (!gone) setErr((e as Error).message || "Couldn't read it from Notion. Try again.");
      } finally {
        if (!gone) setLoading(false);
      }
    })();
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, test.noteIds.join(), notes?.length]);

  // Pinned theory is read from the Notebook when its view opens.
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

  // Pins a Notebook note to this test, or unpins it.
  async function pinNote(id: string, on: boolean) {
    if (pinBusy || !id) return;
    setPinBusy(true);
    setErr("");
    try {
      const ids = on ? test.noteIds.concat(id) : test.noteIds.filter((x) => x !== id);
      const u = await postJson("/api/tests/" + test.id, { noteIds: ids }, "PATCH");
      p.onTests((cur) => cur.map((x) => (x.id === test.id ? (u.test as TestRow) : x)));
      setPinOpen(false);
      if (on) setView("theory");
    } catch (e) {
      setErr((e as Error).message || "Pinning failed. Try again.");
    } finally {
      setPinBusy(false);
    }
  }

  // Everything the student did on this test's homework, read from Notion.
  async function gather(): Promise<TestMaterial> {
    const rows = test.taskIds.map((id) => (tasks || []).find((t) => t.id === id)).filter((t): t is TaskRow => !!t).sort((a, b) => coursePos(a) - coursePos(b));
    if (!rows.length && !pinned.length) throw new UiError(test.taskIds.length ? "The homework of this test isn't in Notion any more. Edit the test and pick topics again." : "This test has no topics yet. Edit it and tick the homework it covers, or pin theory to it from the Notebook.");
    const linked = (notes || []).filter((n) => n.taskId && test.taskIds.includes(n.taskId) && INPUT_KINDS.includes(n.kind) && !test.noteIds.includes(n.id)).concat(pinned);
    await readPages(rows.map((t) => t.id).concat(linked.map((n) => n.id)), (done, all) => setStatus(`Reading your homework and notes from Notion… ${done}/${all}`));
    const tasksMd = rows.map((t) => `## ${taskLabel(t)}\n${pageCache.get(t.id) || ""}`).join("\n\n");
    const notesMd = linked.map((n) => `## ${INPUT_NAME[n.kind]} · ${n.title}\n${cap(pageCache.get(n.id) || "", n.kind === "solution" ? 3500 : 6000)}`).join("\n\n");
    return { name: test.name, topics: test.topics, tasks: tasksMd, notes: notesMd, weak: rows.filter((t) => t.status !== "Done").map((t) => taskLabel(t)) };
  }

  // Saves what was made to the Notebook, linked to the test; it replaces the one made before.
  async function keep(kind: OutKind, body: { md?: string; cards?: Card[] }) {
    setStatus("Saving to your Notebook in Notion…");
    const j = await postJson("/api/notes", { subject: s.code, kind, title: `${test.name} · ${OUT_TITLE[kind]}`, taskId: test.taskIds[0] || null, ...body });
    const note = j.note as NoteRow;
    if (body.md) pageCache.set(note.id, body.md);
    p.onNotes((cur) => [note, ...cur]);
    const old = test.noteIds.filter((id) => (notes || []).find((n) => n.id === id)?.kind === kind);
    const u = await postJson("/api/tests/" + test.id, { noteIds: test.noteIds.filter((id) => !old.includes(id)).concat(note.id) }, "PATCH");
    p.onTests((cur) => cur.map((x) => (x.id === test.id ? (u.test as TestRow) : x)));
    for (const id of old) getJson("/api/notes/" + id, { method: "DELETE" }).then(() => p.onNotes((cur) => cur.filter((n) => n.id !== id))).catch(() => {});
  }

  async function write(kind: "review" | "mock") {
    if (busy) return;
    const ctl = new AbortController();
    ctlRef.current = ctl;
    setBusy(kind);
    setErr("");
    setView(kind);
    setShowAns(false);
    setOut((o) => ({ ...o, [kind]: "" }));
    try {
      const m = await gather();
      setStatus(kind === "review" ? "Writing your review with all the theory and formulas… this can take a minute or two." : "Writing a practice test like the real one…");
      let text = "";
      const paint = painter(() => setOut((o) => ({ ...o, [kind]: text })));
      const res = await readStream({ prompt: kind === "review" ? reviewPrompt(s, m, ask.trim()) : mockTestPrompt(s, m, ask.trim()), effort: "medium" }, ctl.signal, (t) => { text = t; paint.schedule(); });
      paint.stop();
      if (res.text != null) setOut((o) => ({ ...o, [kind]: res.text! }));
      if (res.err) setErr(res.err);
      if (res.text) await keep(kind, { md: res.text });
    } catch (e) {
      setErr(e instanceof UiError ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy(null);
      setStatus("");
    }
  }

  async function makeCards() {
    if (busy) return;
    setBusy("cards");
    setErr("");
    setView("cards");
    try {
      const m = await gather();
      setStatus("Making flashcards from every topic…");
      const j = await postJson("/api/claude/json", { kind: "cards", prompt: testCardsPrompt(s, m) });
      const cards: Card[] = (Array.isArray(j.data?.cards) ? j.data.cards : []).filter((c: Card) => c && c.q && c.a);
      if (!cards.length) throw new UiError("Claude couldn't make cards from this homework. Try again.");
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
  const theoryShown = pinned.map((n) => (n.id in theoryMd ? `## ${n.title}\n\n${theoryMd[n.id]}` : "")).filter(Boolean).join("\n\n");
  const shownMd = view === "sheet" ? sectionOf(review, H.sheet) : view === "review" ? review : view === "mock" ? out.mock || "" : "";
  const ansAt = view === "mock" ? shownMd.search(new RegExp(`^##\\s+${H.ans}`, "m")) : -1;
  const linkedIn = (notes || []).filter((n) => n.taskId && test.taskIds.includes(n.taskId) && INPUT_KINDS.includes(n.kind) && !test.noteIds.includes(n.id));
  const card = out.cards?.[ci];
  const isPast = d != null && d <= 0;
  const timing = p.activeTestId === test.id;
  const views: [View, string, boolean][] = [
    ["review", "Review", !!(outNote("review") || out.review || busy === "review")],
    ["sheet", H.sheet, !!(outNote("review") || out.review)],
    ["mock", "Practice test", !!(outNote("mock") || out.mock || busy === "mock")],
    ["cards", "Flashcards", !!(outNote("cards") || out.cards || busy === "cards")],
    ["theory", "Pinned theory", pinned.length > 0],
  ];
  const shownViews = views.filter((v) => v[2]);

  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <div>
        <button className="linkbtn" type="button" style={{ paddingLeft: 0 }} onClick={() => p.onOpen(null)}>← All tests</button>
        <div className="outhead">
          <div>
            <h1><span className="swatch" style={{ background: s.color, display: "inline-block", marginRight: 10, verticalAlign: "middle" }} />{test.subject} · {test.name}</h1>
            <p className={"note" + (d != null && d >= 0 && d <= 2 && test.status !== "Done" ? " soonnote" : "")}>
              {[test.status === "Done" ? "Done" + (test.grade ? ` · grade ${test.grade}` : "") : whenText(d), testDate(test), test.topics.join(" · ")].filter(Boolean).join(" · ")}
            </p>
          </div>
          <div className="actions">
            <button className="btn ghost sm" type="button" onClick={p.onEdit}>Edit</button>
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
            <li className={r.total && !r.open.length ? "ok" : ""}>
              <span className="ck" aria-hidden="true" />
              <span className="txt"><b>Homework</b><small>{r.done} of {r.total} tasks done{r.open.length ? ". Unfinished topics get extra space in the review." : ""}</small></span>
              {r.open.length > 0 && <button className="btn ghost sm" type="button" onClick={() => p.onTasks(test.subject, r.open.map((t) => t.id).slice(-6))}>Solve the rest</button>}
            </li>
            <li className={r.review ? "ok" : ""}>
              <span className="ck" aria-hidden="true" />
              <span className="txt">
                <b>Review</b>
                <small>{r.review ? "All the theory and formulas, saved in your Notebook." : "Theory and every formula from these topics."}{pinned.length ? ` Your pinned theory goes into it.` : ""}</small>
                <span className="pinlist">
                  {pinned.map((n) => (
                    <button key={n.id} className="fchip" type="button" title="Show pinned theory" onClick={() => { setView("theory"); setShowAns(false); }}>📌 {n.title}</button>
                  ))}
                  {!pinOpen && <button className="fchip" type="button" disabled={!p.notionOk} onClick={() => setPinOpen(true)}>+ Pin theory</button>}
                </span>
                {pinOpen && (
                  <span className="taskrow" style={{ marginTop: 8 }}>
                    {pinnable.length ? (
                      <select className="field" aria-label="Theory to pin" defaultValue="" disabled={pinBusy} onChange={(e) => pinNote(e.target.value, true)}>
                        <option value="" disabled>Pick {test.subject} theory from the Notebook…</option>
                        {pinnable.map((n) => <option key={n.id} value={n.id}>{n.title}</option>)}
                      </select>
                    ) : (
                      <small>No more {test.subject} theory in the Notebook. Add some with Add material on the Notebook tab.</small>
                    )}
                    <button className="btn ghost sm" type="button" disabled={pinBusy} onClick={() => setPinOpen(false)}>{pinBusy ? "Pinning…" : "Cancel"}</button>
                  </span>
                )}
              </span>
            </li>
            <li className={r.mock ? "ok" : ""}>
              <span className="ck" aria-hidden="true" />
              <span className="txt"><b>Practice test</b><small>{r.mock ? "Made. Try it with the timer on, then check the answers." : "A test like the real one, answers at the end."}</small></span>
            </li>
            <li className={r.cards ? "ok" : ""}>
              <span className="ck" aria-hidden="true" />
              <span className="txt"><b>Flashcards</b><small>{deck.total ? `${deck.total} in the ${deck.deck} deck · ${deck.todo ? deck.todo + " to study today" : "nothing due today"}` : r.cards ? "Made. Put them in a deck to study them a little every day." : "Quick cards for every formula and rule, studied a little every day."}</small></span>
              {deck.total > 0 ? (
                <button className={"btn sm" + (deck.todo ? "" : " ghost")} type="button" onClick={() => p.onStudyDeck(deck.deck)}>{deck.todo ? "Study deck" : "Open deck"}</button>
              ) : r.cards && (
                <button className="btn ghost sm" type="button" disabled={deckBusy || !p.notionOk} onClick={fillDeck}>{deckBusy ? "Adding…" : "Put in deck"}</button>
              )}
            </li>
            <li className={r.ms >= STUDY_GOAL_MS ? "ok" : ""}>
              <span className="ck" aria-hidden="true" />
              <span className="txt"><b>Study time</b><small>{dur(r.ms)} of {dur(STUDY_GOAL_MS)}, counting Solve on these tasks.</small></span>
              <button className="btn ghost sm" type="button" disabled={timing} onClick={() => setTimerMsg(p.onStudy(test))}>{timing ? "Timing…" : "Start timer"}</button>
            </li>
          </ul>
          {timerMsg && <div className="msg warn" role="status">{timerMsg}</div>}
        </div>

        <div className="card">
          <h2>What Opti uses</h2>
          <p className="note">
            {r.total} homework {r.total === 1 ? "task" : "tasks"}
            {linkedIn.length ? ` and ${linkedIn.length} ${linkedIn.length === 1 ? "note" : "notes"} you saved on them (${[...new Set(linkedIn.map((n) => INPUT_NAME[n.kind]))].join(", ").toLowerCase()})` : ""}
            {pinned.length ? `, plus ${pinned.length} pinned theory ${pinned.length === 1 ? "note" : "notes"}` : ""}.
            {" "}Finished Solve tasks save their full solution to the Notebook, so the review gets better the more you solve.
          </p>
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
        <button className="act" type="button" disabled={!!busy || !p.claudeOk} onClick={() => write("review")}>
          <b>{r.review ? "New review" : "Review"}</b><small>All the theory and every formula, topic by topic, with methods, common mistakes and a formula sheet</small>
        </button>
        <button className="act" type="button" disabled={!!busy || !p.claudeOk} onClick={() => write("mock")}>
          <b>{r.mock ? "New practice test" : "Practice test"}</b><small>Tasks like the real test with points, the answers kept at the end</small>
        </button>
        <button className="act" type="button" disabled={!!busy || !p.claudeOk} onClick={makeCards}>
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
            ) : <h2>{busy ? OUT_TITLE[busy] : ""}</h2>}
            <div className="actions">
              {busy && busy !== "cards" && <button className="btn ghost sm" type="button" onClick={() => ctlRef.current?.abort()}>Stop</button>}
              {!busy && k && outNote(k) && <a className="btn ghost sm" href={outNote(k)!.url} target="_blank" rel="noreferrer" style={{ textDecoration: "none" }}>Open in Notion</a>}
              {!busy && shownMd && <button className="btn ghost sm" type="button" onClick={() => window.print()}>Print</button>}
            </div>
          </div>
          {status && <div className="status"><span className="spin" aria-hidden="true" /><span>{status}</span></div>}
          {err && <div className="msg bad" role="alert">{err}</div>}
          {loading && !status && <p className="note">Loading from your Notebook…</p>}
          {k && outNote(k) && !busy && <p className="note">Made {shortDate(outNote(k)!.created)}.</p>}

          {view === "theory" ? (
            <>
              {theoryShown && <div className="printable"><Prose text={theoryShown} /></div>}
              <div className="actions">
                {pinned.map((n) => <button key={n.id} className="linkbtn" type="button" disabled={pinBusy} onClick={() => pinNote(n.id, false)}>Unpin {n.title}</button>)}
              </div>
            </>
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
