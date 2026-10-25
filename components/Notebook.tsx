"use client";

import { useState } from "react";
import { subjectColor, type Subject } from "@/lib/subjects";
import { shortDate } from "@/lib/time";
import type { NoteKind, NoteRow } from "@/lib/types";
import Prose from "./Prose";
import { useArmed } from "./useArmed";

const EMPTY = "Nothing saved yet. After a Conspect or Flashcards, or when you press Finished on a Solve task, Opti saves it here. Reviews and practice tests from tests on the Revise tab land here too. Everything is in the Notebook database in Notion.";
const PILL: Record<NoteKind, string> = { formulas: "kf", conspect: "kc", cards: "kk", solution: "ks", review: "kr", mock: "km" };
const KINDS: NoteKind[] = ["conspect", "formulas", "cards", "solution", "review", "mock"];

function NoteItem({ n, kinds, color, onDelete }: { n: NoteRow; kinds: Record<NoteKind, string>; color: string; onDelete: (id: string) => Promise<void> }) {
  const [md, setMd] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [armed, arm] = useArmed();
  const [deleting, setDeleting] = useState(false);

  async function open(isOpen: boolean) {
    if (!isOpen || md != null) return;
    try {
      const r = await fetch("/api/pages?ids=" + n.id, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      setMd(j.pages?.[0]?.md || "");
      setErr("");
    } catch (e) {
      setErr((e as Error).message || "Couldn't read this note from Notion. Try again.");
    }
  }

  async function del() {
    if (!armed) return arm();
    setDeleting(true);
    try {
      await onDelete(n.id);
    } catch (e) {
      setErr((e as Error).message || "Deleting failed. Try again.");
      setDeleting(false);
    }
  }

  return (
    <details onToggle={(e) => open((e.target as HTMLDetailsElement).open)}>
      <summary>
        <span className="swatch" style={{ background: color }} />
        <b>{n.subject} · {n.title}</b>
        <span className={"pill " + PILL[n.kind]}>{kinds[n.kind]}</span>
        <span className="meta">{shortDate(n.created)}</span>
      </summary>
      <div className="nbody">
        {err && <div className="msg bad" role="alert">{err}</div>}
        {md == null && !err && <p className="note">Loading from Notion…</p>}
        {md != null && (md ? <Prose text={md} /> : <p className="note">This note is empty.</p>)}
        <div className="actions">
          <a className="linkbtn" href={n.url} target="_blank" rel="noreferrer">Open in Notion</a>
          <button className="linkbtn" type="button" disabled={deleting} onClick={del}>
            {deleting ? "Deleting…" : armed ? "Tap again to move to Notion's trash" : "Delete"}
          </button>
        </div>
      </div>
    </details>
  );
}

export default function Notebook({ notes, err, kinds, subjects, onDelete }: { notes: NoteRow[] | null; err: string; kinds: Record<NoteKind, string>; subjects: Subject[]; onDelete: (id: string) => Promise<void> }) {
  const [filter, setFilter] = useState("all");
  const [kind, setKind] = useState<"all" | NoteKind>("all");
  const [q, setQ] = useState("");

  const all = notes || [];
  const counts: Record<string, number> = {};
  all.forEach((x) => { counts[x.subject] = (counts[x.subject] || 0) + 1; });
  const chips: [string, string, number][] = [["all", "All", all.length], ...subjects.map((s) => [s.code, s.code, counts[s.code] || 0] as [string, string, number])];
  const ql = q.trim().toLowerCase();
  const list = all.filter((x) => (filter === "all" || x.subject === filter) && (kind === "all" || x.kind === kind) && (!ql || x.title.toLowerCase().includes(ql)));

  return (
    <section id="paneNotes" role="tabpanel" aria-labelledby="tabNotes" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div><h1>Notebook</h1><p className="note">Conspects, formulas, flashcards and solutions you saved, plus reviews and practice tests from the Revise tab, kept in the Notebook database in Notion.</p></div>
      <div className="chiprow" role="group" aria-label="Filter by subject">
        {chips.map(([k, l, c]) => (
          <button className="fchip" type="button" key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>
            {k !== "all" && <span className="swatch" style={{ background: subjectColor(subjects, k) }} />}
            {l} <span style={{ fontWeight: 400 }}>{c}</span>
          </button>
        ))}
      </div>
      <div className="chiprow" role="group" aria-label="Filter by kind">
        {(["all", ...KINDS.filter((k) => all.some((x) => x.kind === k) || k === "conspect" || k === "formulas" || k === "cards")] as ("all" | NoteKind)[]).map((k) => (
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
        {list.map((n) => <NoteItem key={n.id} n={n} kinds={kinds} color={subjectColor(subjects, n.subject)} onDelete={onDelete} />)}
      </div>
    </section>
  );
}
