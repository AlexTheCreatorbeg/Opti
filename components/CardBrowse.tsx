"use client";

import { useMemo, useState } from "react";
import { inDeck, ivlLabel, nextDay, type FlashCard } from "@/lib/srs";
import { useArmed } from "./useArmed";

type StateFilter = "all" | "new" | "learn" | "due" | "review" | "suspended" | "leech";
type Sort = "added" | "due" | "ivl" | "ease" | "lapses" | "front";
const FILTERS: [StateFilter, string][] = [["all", "All"], ["new", "New"], ["learn", "Learning"], ["due", "Due today"], ["review", "Review"], ["suspended", "Suspended"], ["leech", "Leeches"]];
const SORTS: [Sort, string][] = [["added", "Date added"], ["due", "Due"], ["ivl", "Interval"], ["ease", "Ease"], ["lapses", "Lapses"], ["front", "Front"]];

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const plain = (s: string) => s.replace(/\{\{c\d+::([\s\S]*?)(::[\s\S]*?)?\}\}/g, "$1").replace(/[*_`#>$\\]/g, "").replace(/\s+/g, " ").trim();

function dueText(c: FlashCard, now: number) {
  if (c.suspended) return "Suspended";
  if (c.state === "new") return "New";
  if (c.due < nextDay(now)) return c.due <= now ? "Due now" : c.state === "review" ? "Today" : "in " + ivlLabel(c.due - now).replace("<", "");
  return new Date(c.due).toLocaleDateString(undefined, { month: "short", day: "numeric", year: c.due - now > 300 * 86400000 ? "numeric" : undefined });
}

interface Props {
  cards: FlashCard[];
  decks: string[];
  startDeck: string;
  now: number;
  onOpen: (id: string) => void;
  onMove: (ids: string[], deck: string) => void;
  onSuspend: (ids: string[], on: boolean) => void;
  onForget: (ids: string[]) => void;
  onDelete: (ids: string[]) => void;
}

// Anki's browser: search, filter by deck and state, sort, and change many cards at once.
// Search words match the front, back and tags; deck:name and tag:name narrow it too.
export default function CardBrowse(p: Props) {
  const [q, setQ] = useState("");
  const [deck, setDeck] = useState(p.startDeck);
  const [st, setSt] = useState<StateFilter>("all");
  const [sort, setSort] = useState<Sort>("added");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [limit, setLimit] = useState(150);
  const [moveTo, setMoveTo] = useState("");
  const [delArmed, armDel] = useArmed();

  const list = useMemo(() => {
    const words: string[] = [];
    const decks: string[] = [];
    const tags: string[] = [];
    for (const w of q.trim().split(/\s+/).filter(Boolean)) {
      const m = w.match(/^(deck|tag):(.+)$/i);
      if (!m) words.push(fold(w));
      else (m[1].toLowerCase() === "deck" ? decks : tags).push(fold(m[2]).replace(/\*$/, ""));
    }
    const end = nextDay(p.now);
    const out = p.cards.filter((c) => {
      if (deck && !inDeck(c.deck, deck)) return false;
      if (st === "new" && c.state !== "new") return false;
      if (st === "learn" && c.state !== "learning" && c.state !== "relearning") return false;
      if (st === "review" && c.state !== "review") return false;
      if (st === "due" && (c.state === "new" || c.suspended || c.due >= end)) return false;
      if (st === "suspended" && !c.suspended) return false;
      if (st === "leech" && !c.tags.includes("leech")) return false;
      if (decks.some((d) => !fold(c.deck).startsWith(d))) return false;
      if (tags.some((t) => !c.tags.some((x) => fold(x).startsWith(t)))) return false;
      if (words.length) {
        const hay = fold(c.front + " " + c.back + " " + c.tags.join(" "));
        if (words.some((w) => !hay.includes(w))) return false;
      }
      return true;
    });
    const key: Record<Sort, (c: FlashCard) => number | string> = {
      added: (c) => -c.created,
      due: (c) => (c.state === "new" ? Infinity : c.due),
      ivl: (c) => -c.ivl,
      ease: (c) => c.ease,
      lapses: (c) => -c.lapses,
      front: (c) => fold(plain(c.front)),
    };
    const k = key[sort];
    return out.sort((a, b) => { const x = k(a), y = k(b); return x < y ? -1 : x > y ? 1 : 0; });
  }, [p.cards, p.now, q, deck, st, sort]);

  const shown = list.slice(0, limit);
  const picked = [...sel].filter((id) => p.cards.some((c) => c.id === id));
  const allOn = shown.length > 0 && shown.every((c) => sel.has(c.id));
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const anySusp = picked.some((id) => p.cards.find((c) => c.id === id)?.suspended);

  return (
    <div className="fkbrowse">
      <div className="fkfilters">
        <input className="field" type="search" aria-label="Search cards" placeholder="Search… (deck:English tag:leech)" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        <select className="field" aria-label="Deck" value={deck} onChange={(e) => setDeck(e.target.value)}>
          <option value="">All decks</option>
          {p.decks.map((d) => <option key={d} value={d}>{d.replace(/::/g, " › ")}</option>)}
        </select>
        <select className="field" aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
          {SORTS.map(([k, l]) => <option key={k} value={k}>Sort: {l}</option>)}
        </select>
      </div>
      <div className="chiprow" role="group" aria-label="Show">
        {FILTERS.map(([k, l]) => <button key={k} className="fchip" type="button" aria-pressed={st === k} onClick={() => setSt(k)}>{l}</button>)}
      </div>

      {picked.length > 0 && (
        <div className="fkbulk" role="region" aria-label="Selected cards">
          <b>{picked.length} selected</b>
          <form className="fkmove" onSubmit={(e) => { e.preventDefault(); if (moveTo.trim()) { p.onMove(picked, moveTo); setMoveTo(""); } }}>
            <input className="field" list="fkDeckList" aria-label="Move to deck" placeholder="Move to deck…" value={moveTo} onChange={(e) => setMoveTo(e.target.value)} />
            <datalist id="fkDeckList">{p.decks.map((d) => <option key={d} value={d} />)}</datalist>
            <button className="btn ghost sm" type="submit" disabled={!moveTo.trim()}>Move</button>
          </form>
          <button className="btn ghost sm" type="button" onClick={() => p.onSuspend(picked, !anySusp)}>{anySusp ? "Unsuspend" : "Suspend"}</button>
          <button className="btn ghost sm" type="button" onClick={() => p.onForget(picked)}>Forget</button>
          <button className="btn ghost sm fkdanger" type="button" onClick={() => { if (!delArmed) return armDel(); p.onDelete(picked); setSel(new Set()); }}>{delArmed ? "Tap again to delete" : "Delete"}</button>
          <button className="linkbtn" type="button" onClick={() => setSel(new Set())}>Clear</button>
        </div>
      )}

      <p className="note">{list.length} {list.length === 1 ? "card" : "cards"}{list.length !== p.cards.length ? ` of ${p.cards.length}` : ""}</p>
      {list.length > 0 && (
        <ul className="fklist">
          <li className="fkli head">
            <input type="checkbox" aria-label="Select all shown" checked={allOn} onChange={() => setSel(allOn ? new Set() : new Set(shown.map((c) => c.id)))} />
            <span>Card</span><span className="hide-s">Deck</span><span>Due</span>
          </li>
          {shown.map((c) => (
            <li key={c.id} className={"fkli" + (sel.has(c.id) ? " on" : "") + (c.suspended ? " susp" : "")}>
              <input type="checkbox" aria-label="Select card" checked={sel.has(c.id)} onChange={() => toggle(c.id)} />
              <button type="button" className="fkcell" onClick={() => p.onOpen(c.id)}>
                <b>{plain(c.front) || "(empty)"}{c.cloze ? <span className="pill kf">c{c.cloze}</span> : null}</b>
                <small>{plain(c.back)}</small>
              </button>
              <span className="hide-s fkdeck">{c.deck.replace(/::/g, " › ")}</span>
              <span className={"fkdue " + (c.suspended ? "susp" : c.state)}>{dueText(c, p.now)}</span>
            </li>
          ))}
        </ul>
      )}
      {list.length > limit && <button className="btn ghost sm" type="button" style={{ alignSelf: "center" }} onClick={() => setLimit((l) => l + 300)}>Show more ({list.length - limit} left)</button>}
    </div>
  );
}
