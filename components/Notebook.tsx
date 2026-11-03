"use client";

import { useEffect, useRef, useState } from "react";
import { UiError, claudeErr, getJson, postJson } from "@/lib/client";
import { hasRef, nameNotes } from "@/lib/notebook";
import { deckCardsPrompt, theoryPrompt } from "@/lib/prompts";
import { findSubject, subjectColor, type Subject } from "@/lib/subjects";
import { isUpcoming, testDeck } from "@/lib/tests";
import { shortDate } from "@/lib/time";
import { THEORY_KINDS, type Card, type NoteKind, type NoteRow, type TestRow } from "@/lib/types";
import type { AddInput } from "./AddHomework";
import { SaveToDeck, Sheet } from "./CardSheets";
import Prose from "./Prose";
import { useArmed } from "./useArmed";

// The Notebook is the theory library: theory saved from homework (written by itself when a Solve is finished,
// conspects), theory written from material added here, plus solutions and what the Revise
// tab made for tests. A theory note can become flashcards and be pinned to a test, where it
// shows on the test's page and goes into its review.

const EMPTY = "Nothing saved yet. When you press Finished on a Solve task, Opti writes its theory here by itself: formulas, theory and the method. You can also press Add material to put theory from a photo or text here. Everything is in the Notebook database in Notion.";
const PILL: Record<NoteKind, string> = { formulas: "kf", conspect: "kc", cards: "kk", solution: "ks", review: "kr", mock: "km", theory: "kt" };
const KINDS: NoteKind[] = ["theory", "formulas", "conspect", "cards", "solution", "review", "mock"];

const langOf = (s: Subject | undefined): "lt" | "en" => (s && (s.lang === "en" || s.kind === "eng") ? "en" : "lt");
const readNote = async (id: string) => ((await getJson("/api/pages?ids=" + id)).pages?.[0]?.md as string) || "";

interface Props {
  notes: NoteRow[] | null;
  err: string;
  kinds: Record<NoteKind, string>;
  subjects: Subject[];
  tests: TestRow[]; // tests notes can be pinned to; none in Explore
  claudeOk: boolean;
  notionOk: boolean;
  onDelete: (id: string) => Promise<void>;
  onNotes: (f: (cur: NoteRow[]) => NoteRow[]) => void;
  onTests: (f: (cur: TestRow[]) => TestRow[]) => void;
  onOpenTest: (id: string) => void;
  onStudyDeck: (deck: string) => void;
  onAdd: () => void; // opens the Add material sheet
  incoming: AddInput | null; // material sent from that sheet, to write as theory
  onIncomingDone: () => void;
}

// A note's tests: the ones it is pinned to.
const pinnedTo = (n: NoteRow, tests: TestRow[]) => tests.filter((t) => t.noteIds.includes(n.id));

function NoteItem({ n, p }: { n: NoteRow; p: Props }) {
  const [md, setMd] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [armed, arm] = useArmed();
  const [deleting, setDeleting] = useState(false);
  const [panel, setPanel] = useState<"" | "pin" | "rename">("");
  const [title, setTitle] = useState(n.title);
  const [pinTo, setPinTo] = useState("");
  const [busy, setBusy] = useState("");
  const [cards, setCards] = useState<Card[] | null>(null);
  const s = findSubject(p.subjects, n.subject);
  const theory = THEORY_KINDS.includes(n.kind);
  const pinned = pinnedTo(n, p.tests);
  // Tests of this subject it can still go on: upcoming ones first.
  const free = p.tests.filter((t) => t.subject === n.subject && t.status !== "Done" && !t.noteIds.includes(n.id)).sort((a, b) => +isUpcoming(b) - +isUpcoming(a) || (a.date || "9").localeCompare(b.date || "9"));

  async function open(isOpen: boolean) {
    if (!isOpen || md != null) return;
    try {
      setMd(await readNote(n.id));
      setErr("");
    } catch (e) {
      setErr((e as Error).message || "Couldn't read this note from Notion. Try again.");
    }
  }

  async function del() {
    if (!armed) return arm();
    setDeleting(true);
    try {
      await p.onDelete(n.id);
    } catch (e) {
      setErr((e as Error).message || "Deleting failed. Try again.");
      setDeleting(false);
    }
  }

  async function rename() {
    const t = title.replace(/\s+/g, " ").trim();
    if (!t || busy) return;
    if (t === n.title) return setPanel("");
    setBusy("rename");
    try {
      await postJson("/api/notes/" + n.id, { title: t }, "PATCH");
      p.onNotes((cur) => cur.map((x) => (x.id === n.id ? { ...x, title: t } : x)));
      setPanel("");
      setErr("");
    } catch (e) {
      setErr((e as Error).message || "Renaming failed. Try again.");
    } finally {
      setBusy("");
    }
  }

  // Pinning adds the note to the test's Notes in Notion, next to its review and practice test.
  async function pin(t: TestRow, on: boolean) {
    if (busy) return;
    setBusy("pin");
    setErr("");
    try {
      const ids = on ? t.noteIds.concat(n.id) : t.noteIds.filter((id) => id !== n.id);
      const u = await postJson("/api/tests/" + t.id, { noteIds: ids }, "PATCH");
      p.onTests((cur) => cur.map((x) => (x.id === t.id ? (u.test as TestRow) : x)));
      setMsg(on ? `Pinned to ${t.name}. It is now part of what the test is built from.` : `Unpinned from ${t.name}.`);
      setPanel("");
      setPinTo("");
    } catch (e) {
      setErr((e as Error).message || "Pinning failed. Try again.");
    } finally {
      setBusy("");
    }
  }

  async function makeCards() {
    if (busy) return;
    setBusy("cards");
    setErr("");
    setMsg("");
    try {
      const text = md ?? (await readNote(n.id));
      if (md == null) setMd(text);
      if (!text.trim()) throw new UiError("This note is empty, so there's nothing to make cards from.");
      const j = await postJson("/api/claude/json", { kind: "cards", prompt: deckCardsPrompt(`# ${n.title}\n\n${text}`, langOf(s), 15) });
      const list: Card[] = (Array.isArray(j.data?.cards) ? j.data.cards : []).filter((c: Card) => c && c.q && c.a);
      if (!list.length) throw new UiError("Claude made no cards from this note. Try again.");
      setCards(list);
    } catch (e) {
      setErr(e instanceof UiError ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy("");
    }
  }

  // Cards go to the deck of the test it is pinned to, else a deck named after the theory.
  const deck = pinned[0] ? testDeck(pinned[0]) : `${n.subject}::${n.title.replace(/::/g, " ").slice(0, 80)}`;

  return (
    <>
      <details onToggle={(e) => open((e.target as HTMLDetailsElement).open)}>
        <summary>
          <span className="swatch" style={{ background: s?.color || subjectColor(p.subjects, n.subject) }} />
          <b>{n.title}</b>
          <span className="meta">{n.subject}</span>
          {pinned.map((t) => <span key={t.id} className="pill kp" title={"Pinned to " + t.name}>📌 {t.name}</span>)}
          <span className={"pill " + PILL[n.kind]}>{p.kinds[n.kind]}</span>
          <span className="meta">{shortDate(n.created)}</span>
        </summary>
        <div className="nbody">
          {err && <div className="msg bad" role="alert">{err}</div>}
          {msg && <div className="msg ok" role="status">{msg}</div>}
          {md == null && !err && <p className="note">Loading from Notion…</p>}
          {md != null && (md ? <Prose text={md} /> : <p className="note">This note is empty.</p>)}
          {panel === "rename" && (
            <div className="nbpanel">
              <label className="lbl" htmlFor={"rn" + n.id}>Name of the theory</label>
              <div className="taskrow">
                <input className="field" id={"rn" + n.id} autoFocus maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") rename(); if (e.key === "Escape") setPanel(""); }} />
                <button className="btn sm" type="button" disabled={!!busy || !title.trim()} onClick={rename}>{busy === "rename" ? "Saving…" : "Save"}</button>
              </div>
            </div>
          )}
          {panel === "pin" && (
            <div className="nbpanel">
              {free.length ? (
                <>
                  <label className="lbl" htmlFor={"pt" + n.id}>Pin to which {n.subject} test?</label>
                  <div className="taskrow">
                    <select className="field" id={"pt" + n.id} value={pinTo || free[0].id} onChange={(e) => setPinTo(e.target.value)}>
                      {free.map((t) => <option key={t.id} value={t.id}>{t.name}{t.date ? ` · ${t.date}` : ""}</option>)}
                    </select>
                    <button className="btn sm" type="button" disabled={!!busy} onClick={() => pin(free.find((t) => t.id === (pinTo || free[0].id))!, true)}>{busy === "pin" ? "Pinning…" : "Pin"}</button>
                  </div>
                </>
              ) : (
                <p className="note">{pinned.length ? `It's on every ${n.subject} test already.` : `No ${n.subject} tests yet. Make one on the Revise tab, then pin this theory to it.`}</p>
              )}
              {pinned.map((t) => (
                <div key={t.id} className="taskrow">
                  <span style={{ flex: 1 }}>📌 {t.name}</span>
                  <button className="linkbtn" type="button" onClick={() => p.onOpenTest(t.id)}>Open test</button>
                  <button className="linkbtn" type="button" disabled={!!busy} onClick={() => pin(t, false)}>Unpin</button>
                </div>
              ))}
            </div>
          )}
          {busy === "cards" && <div className="status"><span className="spin" aria-hidden="true" /><span>Claude is making flashcards from this theory…</span></div>}
          <div className="actions">
            {(theory || n.kind === "review") && (
              <button className="btn sm" type="button" disabled={!!busy || !p.claudeOk || md === ""} onClick={makeCards}>Make flashcards</button>
            )}
            {theory && p.tests.length > 0 && (
              <button className="btn ghost sm" type="button" aria-expanded={panel === "pin"} onClick={() => setPanel(panel === "pin" ? "" : "pin")}>{pinned.length ? "Pinned · change" : "Pin to test"}</button>
            )}
            <button className="btn ghost sm" type="button" aria-expanded={panel === "rename"} onClick={() => { setTitle(n.title); setPanel(panel === "rename" ? "" : "rename"); }}>Rename</button>
            <a className="linkbtn" href={n.url} target="_blank" rel="noreferrer">Open in Notion</a>
            <button className="linkbtn" type="button" disabled={deleting} onClick={del}>
              {deleting ? "Deleting…" : armed ? "Tap again to move to Notion's trash" : "Delete"}
            </button>
          </div>
        </div>
      </details>
        {cards && (
          <SaveToDeck
            cards={cards}
            deck={deck}
            intro={<p className="note">Claude made {cards.length} {cards.length === 1 ? "card" : "cards"} from <b>{n.title}</b>.{pinned[0] ? ` They go into the deck of ${pinned[0].name}, so they count on that test's page.` : " Pin this theory to a test first to put them in that test's deck."}</p>}
            onClose={() => setCards(null)}
            onStudy={(d) => { setCards(null); p.onStudyDeck(d); }}
          />
        )}
    </>
  );
}

// Material from the Add material sheet becomes one theory note, checked before it is saved.
function TheorySheet({ input, subjects, onSaved, onClose }: { input: AddInput; subjects: Subject[]; onSaved: (n: NoteRow) => void; onClose: () => void }) {
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [out, setOut] = useState<{ title: string; md: string } | null>(null);
  const ctl = useRef<AbortController | null>(null);
  const started = useRef(false);
  const s = findSubject(subjects, input.subject || "");

  async function write() {
    if (!s) return setErr("Pick a subject in Add material and try again.");
    setBusy(input.photos.length ? "Claude is reading your material and writing the theory…" : "Claude is writing the theory…");
    setErr("");
    ctl.current = new AbortController();
    try {
      const r = await fetch("/api/claude/json", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "theory", prompt: theoryPrompt(s, input.text, input.note, input.photos.length), images: input.photos.map((p) => ({ data: p.data, mediaType: p.mediaType })) }),
        signal: ctl.current.signal,
      });
      if (r.status === 401) location.replace("/login");
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new UiError(claudeErr(j.code));
      const md = String(j.data?.md || "").trim();
      if (!md) throw new UiError("Claude found no theory in this material. Add a clearer photo or more text.");
      setOut({ title: String(j.data?.title || "").replace(/\s+/g, " ").trim().slice(0, 120), md });
    } catch (e) {
      if ((e as Error).name !== "AbortError") setErr(e instanceof UiError ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy("");
    }
  }

  // Claude starts as soon as the sheet opens (once, even when React runs effects twice).
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => { await write(); })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function save() {
    if (!s || !out || !out.title.trim() || busy) return;
    setBusy("Saving to your Notebook in Notion…");
    setErr("");
    try {
      const j = await postJson("/api/notes", { subject: s.code, kind: "theory", title: out.title.trim(), taskId: null, md: out.md });
      onSaved(j.note as NoteRow);
    } catch (e) {
      setErr((e as Error).message || "Saving failed. Try again.");
      setBusy("");
    }
  }

  const close = () => { ctl.current?.abort(); onClose(); };

  return (
    <Sheet title={`New ${s?.code || ""} theory`.replace("  ", " ")} onClose={close} wide busy={busy.startsWith("Saving")}>
      <div className="fkform">
        {out && (
          <>
            <div>
              <label className="lbl" htmlFor="amTitle">Name of the theory</label>
              <input className="field" id="amTitle" maxLength={120} value={out.title} onChange={(e) => setOut({ ...out, title: e.target.value })} />
            </div>
            <div className="nbpreview"><Prose text={out.md} /></div>
          </>
        )}
        {busy && <div className="status"><span className="spin" aria-hidden="true" /><span>{busy}</span></div>}
        {err && <div className="msg bad" role="alert">{err}</div>}
        <div className="ptbar">
          <button className="btn ghost" type="button" disabled={busy.startsWith("Saving")} onClick={close}>Cancel</button>
          {!out && !busy && err && <button className="btn" type="button" onClick={write}>Try again</button>}
          {out && <button className="btn" type="button" disabled={!!busy || !out.title.trim()} onClick={save}>Save to Notebook</button>}
        </div>
      </div>
    </Sheet>
  );
}

// Notes named by page and exercise ("108 psl., 15, 16") get a theory name from Claude, in Notion too.
function NameOld({ notes, subjects, onNotes }: { notes: NoteRow[]; subjects: Subject[]; onNotes: Props["onNotes"] }) {
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  async function run() {
    if (busy) return;
    setErr("");
    let done = 0;
    try {
      for (let i = 0; i < notes.length; i += 6) {
        const batch = notes.slice(i, i + 6);
        setBusy(`Naming ${done + 1}–${done + batch.length} of ${notes.length}…`);
        const j = await getJson("/api/pages?ids=" + batch.map((n) => n.id).join(","));
        const mds = batch.map((n) => (j.pages as { id: string; md: string }[]).find((x) => x.id === n.id)?.md || "");
        const names = await nameNotes(batch.map((n, k) => ({ subject: n.subject, md: mds[k] || n.title, title: n.title })), langOf(findSubject(subjects, batch[0].subject) || undefined));
        for (let k = 0; k < batch.length; k++) {
          const t = names[k];
          if (!t || t === batch[k].title) continue;
          await postJson("/api/notes/" + batch[k].id, { title: t }, "PATCH");
          onNotes((cur) => cur.map((x) => (x.id === batch[k].id ? { ...x, title: t } : x)));
        }
        done += batch.length;
      }
    } catch (e) {
      setErr((e as Error).message || "Naming stopped. Try again.");
    } finally {
      setBusy("");
    }
  }
  return (
    <div className="msg warn nbold" role="status">
      <span>{notes.length} {notes.length === 1 ? "note is" : "notes are"} named by page and exercise numbers. Opti can name {notes.length === 1 ? "it" : "them"} by the theory instead, in Notion too.</span>
      <button className="btn sm" type="button" disabled={!!busy} onClick={run}>{busy || "Name by theory"}</button>
      {err && <span className="bad">{err}</span>}
    </div>
  );
}

export default function Notebook(p: Props) {
  const { notes, err, kinds, subjects } = p;
  const [filter, setFilter] = useState("all");
  const [kind, setKind] = useState<"all" | NoteKind>("all");
  const [q, setQ] = useState("");

  const all = notes || [];
  const counts: Record<string, number> = {};
  all.forEach((x) => { counts[x.subject] = (counts[x.subject] || 0) + 1; });
  const chips: [string, string, number][] = [["all", "All", all.length], ...subjects.map((s) => [s.code, s.code, counts[s.code] || 0] as [string, string, number])];
  const ql = q.trim().toLowerCase();
  const list = all.filter((x) => (filter === "all" || x.subject === filter) && (kind === "all" || x.kind === kind) && (!ql || x.title.toLowerCase().includes(ql)));
  const old = all.filter((x) => x.kind !== "review" && x.kind !== "mock" && hasRef(x.title));

  return (
    <section id="paneNotes" role="tabpanel" aria-labelledby="tabNotes" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="outhead">
        <div><h1>Notebook</h1><p className="note">Your theory library, kept in the Notebook database in Notion. Open a note to make flashcards from it or pin it to a test.</p></div>
        <button className="btn" type="button" disabled={!p.claudeOk || !p.notionOk || !subjects.length} onClick={p.onAdd}>Add material</button>
      </div>
      {old.length > 0 && p.claudeOk && <NameOld notes={old} subjects={subjects} onNotes={p.onNotes} />}
      <div className="chiprow" role="group" aria-label="Filter by subject">
        {chips.map(([k, l, c]) => (
          <button className="fchip" type="button" key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>
            {k !== "all" && <span className="swatch" style={{ background: subjectColor(subjects, k) }} />}
            {l} <span style={{ fontWeight: 400 }}>{c}</span>
          </button>
        ))}
      </div>
      <div className="chiprow" role="group" aria-label="Filter by kind">
        {(["all", ...KINDS.filter((k) => all.some((x) => x.kind === k) || k === "theory" || k === "formulas" || k === "conspect")] as ("all" | NoteKind)[]).map((k) => (
          <button className="fchip" type="button" key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{k === "all" ? "Everything" : kinds[k]}</button>
        ))}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, maxWidth: 420 }}>
        <label className="lbl" htmlFor="noteSearch">Search titles</label>
        <input className="field" id="noteSearch" type="search" placeholder="e.g. diskriminantas, Present Perfect" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {err && <div className="msg bad" role="alert">{err}</div>}
      {notes == null && !err && <p className="note">Loading the Notebook from Notion…</p>}
      {notes != null && !list.length && <p className="note">{all.length ? "No notes match." : EMPTY}</p>}
      <div className="notes">
        {list.map((n) => <NoteItem key={n.id} n={n} p={p} />)}
      </div>
      {p.incoming && (
        <TheorySheet
          key={p.incoming.photos.length + p.incoming.text}
          input={p.incoming}
          subjects={subjects}
          onClose={p.onIncomingDone}
          onSaved={(n) => { p.onNotes((cur) => [n, ...cur]); p.onIncomingDone(); setFilter("all"); setKind("all"); setQ(""); }}
        />
      )}
    </section>
  );
}
