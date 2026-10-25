"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getJson } from "@/lib/client";
import { addCards, applyPending, flush, limitsFor, loadBuried, loadCache, loadDecks, loadLog, loadPending, queue, reviewsToday, saveBuried, saveCache, saveDecks, saveLog, todayLog, type DeckStore, type LogEntry } from "@/lib/cardSync";
import { DEFAULT_LIMITS, SEP, answer, cleanDeck, deckCounts, deckTree, inDeck, ivlLabel, leaf, nextDay, resetSched, type CardFields, type FlashCard, type Rating, type Sched } from "@/lib/srs";
import { daysUntil, deckTest, isUpcoming, testDeck, whenText } from "@/lib/tests";
import { dur } from "@/lib/time";
import type { TestRow } from "@/lib/types";
import CardBrowse from "./CardBrowse";
import { CardEditor, ImportSheet, MakeSheet } from "./CardSheets";
import CardStudy from "./CardStudy";
import { useArmed } from "./useArmed";

type View = { k: "decks" } | { k: "deck"; deck: string } | { k: "study"; deck: string } | { k: "browse"; deck: string };
type Sheet = null | { k: "add"; deck: string } | { k: "edit"; id: string } | { k: "import"; deck: string } | { k: "make"; deck: string } | { k: "options"; deck: string } | { k: "newdeck" };
interface Undo { id: string; before: Sched; logLen: number }

const SCHED_KEYS: (keyof Sched)[] = ["state", "due", "ivl", "ease", "step", "reps", "lapses", "introduced", "last", "tags"];
const schedOf = (c: FlashCard) => Object.fromEntries(SCHED_KEYS.map((k) => [k, c[k]])) as Sched;

// Notion's search can lag a few seconds behind a new page, so cards made here a moment ago stay.
function merge(server: FlashCard[], cache: FlashCard[] | null) {
  const fresh = (cache || []).filter((c) => Date.now() - c.created < 120000 && !server.some((s) => s.id === c.id));
  return applyPending(server.concat(fresh), loadPending());
}

interface Props {
  notionOk: boolean;
  claudeOk: boolean;
  tests: TestRow[]; // School tests in this mode (none in Explore), each with its own deck
  start: { deck: string; study: boolean } | null; // a deck to open straight away, e.g. from a test
  onOpenTest: (id: string) => void;
}

export default function Flashcards({ notionOk, claudeOk, tests, start, onOpenTest }: Props) {
  const [cards, setCards] = useState<FlashCard[] | null>(() => { const c = loadCache(); return c ? applyPending(c, loadPending()) : null; });
  const [loadErr, setLoadErr] = useState("");
  const [loading, setLoading] = useState(false);
  const [left, setLeft] = useState(() => Object.keys(loadPending()).length);
  const [syncErr, setSyncErr] = useState("");
  const [decks, setDecksState] = useState<DeckStore>(loadDecks);
  const [log, setLogState] = useState<LogEntry[]>(loadLog);
  const [now, setNow] = useState(() => Date.now());
  const [buried, setBuriedState] = useState(() => loadBuried(Date.now()));
  const [view, setView] = useState<View>(() => (start ? { k: start.study ? "study" : "deck", deck: start.deck } : { k: "decks" }));
  const [sheet, setSheet] = useState<Sheet>(null);
  const [undo, setUndo] = useState<Undo[]>([]);
  const [toast, setToast] = useState("");
  const cardsRef = useRef<FlashCard[]>(cards || []);

  const commit = useCallback((next: FlashCard[]) => { cardsRef.current = next; setCards(next); saveCache(next); }, []);
  const setDecks = (d: DeckStore) => { setDecksState(d); saveDecks(d); };
  const setLog = (l: LogEntry[]) => { setLogState(l); saveLog(l); };
  const say = (t: string) => { setToast(t); setTimeout(() => setToast((x) => (x === t ? "" : x)), 3500); };

  const sync = useCallback(async () => {
    const err = await flush(setLeft);
    setSyncErr(err);
    setLeft(Object.keys(loadPending()).length);
  }, []);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const j = await getJson("/api/cards");
      commit(merge(j.cards as FlashCard[], loadCache()));
      setLoadErr("");
    } catch (e) {
      setLoadErr((e as Error).message);
      if (!cardsRef.current.length) setCards((c) => c ?? []);
    } finally {
      setLoading(false);
    }
  }, [commit]);

  useEffect(() => {
    if (!notionOk) return;
    Promise.resolve().then(sync).then(reload);
  }, [notionOk, sync, reload]);

  // Due counts move with the clock; a new study day clears the buried cards.
  useEffect(() => {
    const t = setInterval(() => { const n = Date.now(); setNow(n); setBuriedState(loadBuried(n)); }, 20000);
    return () => clearInterval(t);
  }, []);

  // ---------- changes ----------
  const change = useCallback((id: string, f: CardFields) => {
    commit(cardsRef.current.map((c) => (c.id === id ? { ...c, ...f } : c)));
    queue(id, f);
    setLeft(Object.keys(loadPending()).length);
    sync();
  }, [commit, sync]);
  const changeMany = (ids: string[], f: (c: FlashCard) => CardFields) => {
    const set = new Set(ids);
    commit(cardsRef.current.map((c) => {
      if (!set.has(c.id)) return c;
      const x = f(c);
      queue(c.id, x);
      return { ...c, ...x };
    }));
    setLeft(Object.keys(loadPending()).length);
    sync();
  };
  const remove = (ids: string[]) => {
    const set = new Set(ids);
    commit(cardsRef.current.filter((c) => !set.has(c.id)));
    ids.forEach((id) => queue(id, null));
    setUndo((u) => u.filter((x) => !set.has(x.id)));
    setLeft(Object.keys(loadPending()).length);
    sync();
  };
  async function add(list: CardFields[], onProgress?: (n: number) => void) {
    const r = await addCards(list, onProgress);
    if (r.made.length) commit(cardsRef.current.concat(r.made));
    return r;
  }

  // ---------- studying ----------
  function onAnswer(c: FlashCard, r: Rating, ms: number) {
    const t = Date.now();
    setUndo((u) => u.concat({ id: c.id, before: schedOf(c), logLen: log.length }).slice(-30));
    setLog(log.concat({ t, id: c.id, deck: c.deck, r, was: c.state, ms: Math.min(ms, 60000) }));
    change(c.id, answer(c, r, t));
    setNow(t);
  }
  function onUndo() {
    const u = undo[undo.length - 1];
    if (!u) return null;
    setUndo(undo.slice(0, -1));
    setLog(log.slice(0, u.logLen));
    change(u.id, u.before);
    return u.id;
  }
  function bury(id: string) {
    const b = new Set(buried).add(id);
    setBuriedState(b);
    saveBuried(b, Date.now());
  }

  // ---------- decks ----------
  const all = useMemo(() => cards || [], [cards]);
  const names = useMemo(() => deckTree(all.map((c) => c.deck).concat(decks.extra)), [all, decks.extra]);
  const deckNames = names.length ? names : ["Default"];
  const counts = (deck: string) => deckCounts(all, deck, now, limitsFor(decks, deck), buried, reviewsToday(log, deck, now));
  const hasKids = (d: string) => names.some((n) => n.startsWith(d + SEP));
  const hidden = (d: string) => decks.folded.some((f) => d.startsWith(f + SEP));
  const fold = (d: string) => setDecks({ ...decks, folded: decks.folded.includes(d) ? decks.folded.filter((x) => x !== d) : decks.folded.concat(d) });
  const openDeck = (d: string) => { setView({ k: "deck", deck: d }); setDecks({ ...decks, last: d }); };
  const today = todayLog(log, now);
  // Upcoming tests, soonest first, so their decks can be studied before the day.
  const soon = tests.filter((t) => isUpcoming(t, now)).sort((a, b) => (daysUntil(a, now) ?? 99) - (daysUntil(b, now) ?? 99));
  const testOf = (d: string) => deckTest(d, tests, now);
  const todayMs = today.reduce((t, e) => t + e.ms, 0);

  function renameDeck(from: string, to: string, base = decks) {
    to = cleanDeck(to);
    if (to === from) return setDecks(base);
    const swap = (d: string) => (inDeck(d, from) ? to + d.slice(from.length) : d);
    changeMany(all.filter((c) => inDeck(c.deck, from)).map((c) => c.id), (c) => ({ deck: swap(c.deck) }));
    const limits = Object.fromEntries(Object.entries(base.limits).map(([k, v]) => [swap(k), v]));
    setDecks({ ...base, extra: [...new Set(base.extra.map(swap))], limits, folded: base.folded.map(swap), last: swap(base.last) });
    if (view.k !== "decks") setView({ ...view, deck: swap(view.deck) });
  }
  function deleteDeck(d: string) {
    remove(all.filter((c) => inDeck(c.deck, d)).map((c) => c.id));
    setDecks({ ...decks, extra: decks.extra.filter((x) => !inDeck(x, d)), folded: decks.folded.filter((x) => !inDeck(x, d)) });
    setView({ k: "decks" });
  }

  const editing = sheet?.k === "edit" ? all.find((c) => c.id === sheet.id) || null : null;
  const studying = view.k === "study";

  return (
    <section id="paneCards" className="fk">
      {!studying && (
        <div className="outhead">
          <div>
            <h1>{view.k === "browse" ? "Browse" : "Flashcards"}</h1>
            <p className="note">
              {view.k === "browse" ? "Every card, searchable. Tap one to edit it." : "Decks with spaced repetition, like Anki: answer Again, Hard, Good or Easy and Opti shows each card again right before you'd forget it."}
            </p>
          </div>
          <div className="actions">
            {view.k !== "decks" && <button className="btn ghost sm" type="button" onClick={() => setView({ k: "decks" })}>All decks</button>}
            {view.k !== "browse" && <button className="btn ghost sm" type="button" disabled={!all.length} onClick={() => setView({ k: "browse", deck: view.k === "deck" ? view.deck : "" })}>Browse</button>}
            <button className="btn sm" type="button" disabled={!notionOk} onClick={() => setSheet({ k: "add", deck: view.k === "decks" || view.k === "browse" ? decks.last : view.deck })}>Add cards</button>
          </div>
        </div>
      )}

      {!notionOk && <div className="msg warn" role="status">Flashcards live in Notion. Add NOTION_TOKEN to .env.local and restart the dev server.</div>}
      {loadErr && <div className="msg bad" role="alert">{loadErr} {cards?.length ? "Showing the copy saved on this device." : ""} <button className="linkbtn" type="button" onClick={reload}>Try again</button></div>}
      {syncErr && <div className="msg warn" role="status">{left} {left === 1 ? "change isn’t" : "changes aren’t"} in Notion yet: {syncErr} They’re kept on this device. <button className="linkbtn" type="button" onClick={sync}>Try again</button></div>}
      {toast && <div className="msg ok" role="status">{toast}</div>}

      {view.k === "decks" && (
        <>
          {cards == null && notionOk ? <p className="note">Loading your decks from Notion…</p> : (
            <>
              <div className="fktoday">
                <span>{today.length ? <>Studied <b>{today.length}</b> {today.length === 1 ? "card" : "cards"} in <b>{dur(todayMs)}</b> today ({(todayMs / 1000 / today.length).toFixed(1)}s/card).</> : all.length ? "Nothing studied yet today." : "No cards yet."}</span>
                {(loading || left > 0) && <span className="note">{loading ? "Syncing with Notion…" : `${left} ${left === 1 ? "change" : "changes"} saving…`}</span>}
              </div>
              {soon.length > 0 && (
                <div className="card">
                  <h2>Tests coming up</h2>
                  <ul className="dlist">
                    {soon.map((t) => {
                      const d = testDeck(t);
                      const has = all.some((c) => inDeck(c.deck, d));
                      const n = has ? counts(d) : null;
                      const days = daysUntil(t, now);
                      return (
                        <li key={t.id}>
                          <span className="txt">
                            <b>{t.subject} · {t.name}</b>
                            <small className={days != null && days <= 2 ? "soon" : ""}>{whenText(days)} · {n ? `${n.new + n.learn + n.due} to study in ${d}` : "No cards yet. Make them on the test."}</small>
                          </span>
                          {n && n.new + n.learn + n.due > 0 && <button className="btn sm" type="button" onClick={() => { setDecks({ ...decks, last: d }); setView({ k: "study", deck: d }); }}>Study</button>}
                          <button className="btn ghost sm" type="button" onClick={() => onOpenTest(t.id)}>{n ? "Open test" : "Make cards"}</button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
              <div className="fkdecks" role="table" aria-label="Decks">
                <div className="fkrow head" role="row">
                  <span role="columnheader">Deck</span>
                  <span role="columnheader" className="n new">New</span>
                  <span role="columnheader" className="n learn">Learn</span>
                  <span role="columnheader" className="n due">Due</span>
                  <span role="columnheader" aria-label="Options" />
                </div>
                {deckNames.filter((d) => !hidden(d)).map((d) => {
                  const n = counts(d);
                  const depth = d.split(SEP).length - 1;
                  const kids = hasKids(d);
                  const z = (x: number, cls: string) => <span role="cell" className={"n " + cls + (x ? "" : " zero")}>{x}</span>;
                  return (
                    <div className="fkrow" role="row" key={d}>
                      <span role="cell" className="name" style={{ paddingLeft: depth * 22 }}>
                        {kids ? <button type="button" className="fold" aria-label={(decks.folded.includes(d) ? "Open " : "Fold ") + leaf(d)} aria-expanded={!decks.folded.includes(d)} onClick={() => fold(d)}>{decks.folded.includes(d) ? "+" : "−"}</button> : <span className="fold" aria-hidden="true" />}
                        <button type="button" className="dname" onClick={() => openDeck(d)}>{leaf(d)}</button>
                        {(() => { const t = testOf(d); return t && testDeck(t) === d && isUpcoming(t, now) && <span className="pill km fktest">Test {whenText(daysUntil(t, now)).toLowerCase()}</span>; })()}
                      </span>
                      {z(n.new, "new")}{z(n.learn, "learn")}{z(n.due, "due")}
                      <span role="cell"><button type="button" className="gear" aria-label={"Options for " + d} onClick={() => setSheet({ k: "options", deck: d })}>⋯</button></span>
                    </div>
                  );
                })}
              </div>
              <div className="actions">
                <button className="btn ghost sm" type="button" disabled={!notionOk} onClick={() => setSheet({ k: "newdeck" })}>Create deck</button>
                <button className="btn ghost sm" type="button" disabled={!notionOk} onClick={() => setSheet({ k: "import", deck: decks.last })}>Import</button>
                <button className="btn ghost sm" type="button" disabled={!notionOk || !claudeOk} onClick={() => setSheet({ k: "make", deck: decks.last })}>Make cards with Claude</button>
              </div>
              {!all.length && <p className="note">Start with Add cards, import a deck exported from Anki (File, Export, Notes in Plain Text) or a Quizlet list, or let Claude make cards from your notes. Flashcards from the Subjects tab can be saved into a deck too{tests.length ? ", and flashcards made on a test go into that test's own deck" : ""}.</p>}
            </>
          )}
        </>
      )}

      {view.k === "deck" && (() => {
        const d = view.deck;
        const n = counts(d);
        const mine = all.filter((c) => inDeck(c.deck, d));
        const any = n.new + n.learn + n.due > 0;
        const soon = mine.filter((c) => !c.suspended && c.state !== "new" && c.due >= now).sort((a, b) => a.due - b.due)[0];
        const tomorrow = mine.filter((c) => !c.suspended && c.state !== "new" && c.due < nextDay(now) + 86400000).length;
        const test = testOf(d);
        return (
          <div className="card fkover">
            <div>
              <h2>{d.includes(SEP) ? d.split(SEP).slice(0, -1).join(" › ") : "Deck"}</h2>
              <h1 className="fkdeckname">{leaf(d)}</h1>
            </div>
            <div className="fkbig">
              <div><span className="n new">{n.new}</span><small>New</small></div>
              <div><span className="n learn">{n.learn}</span><small>Learning</small></div>
              <div><span className="n due">{n.due}</span><small>To review</small></div>
            </div>
            {any ? (
              <button className="btn fkstudy" type="button" onClick={() => setView({ k: "study", deck: d })} autoFocus>Study now</button>
            ) : (
              <div className="msg ok" role="status">
                {mine.length ? <>Congratulations! You have finished this deck for now.{soon ? ` Next card ${soon.due - now < 86400000 ? "in " + ivlLabel(soon.due - now).replace("<", "") : "on " + new Date(soon.due).toLocaleDateString(undefined, { weekday: "long" })}; ${tomorrow} due by tomorrow.` : ""}</> : "This deck is empty. Add some cards."}
              </div>
            )}
            {test && (
              <button type="button" className="resume" onClick={() => onOpenTest(test.id)}>
                <span className="txt"><small>For a test · {test.status === "Done" ? "done" : whenText(daysUntil(test, now))}</small><b>{test.subject} · {test.name}</b></span>
                <span className="go" aria-hidden="true">→</span>
              </button>
            )}
            <p className="note">{mine.length} {mine.length === 1 ? "card" : "cards"} · {mine.filter((c) => c.state === "new").length} new · {mine.filter((c) => c.suspended).length} suspended · limits {limitsFor(decks, d).newPerDay} new and {limitsFor(decks, d).revPerDay} reviews a day</p>
            <div className="actions">
              <button className="btn ghost sm" type="button" onClick={() => setSheet({ k: "add", deck: d })}>Add cards</button>
              <button className="btn ghost sm" type="button" disabled={!mine.length} onClick={() => setView({ k: "browse", deck: d })}>Browse</button>
              <button className="btn ghost sm" type="button" disabled={!claudeOk} onClick={() => setSheet({ k: "make", deck: d })}>Make with Claude</button>
              <button className="btn ghost sm" type="button" onClick={() => setSheet({ k: "import", deck: d })}>Import</button>
              <button className="btn ghost sm" type="button" onClick={() => setSheet({ k: "options", deck: d })}>Options</button>
            </div>
          </div>
        );
      })()}

      {view.k === "study" && (
        <CardStudy
          deck={view.deck}
          cards={all}
          now={now}
          limits={limitsFor(decks, view.deck)}
          buried={buried}
          reviewedToday={reviewsToday(log, view.deck, now)}
          paused={!!sheet}
          canUndo={undo.length > 0}
          onAnswer={onAnswer}
          onUndo={onUndo}
          onEdit={(id) => setSheet({ k: "edit", id })}
          onSuspend={(id) => { change(id, { suspended: true }); say("Card suspended. Find it in Browse to bring it back."); }}
          onBury={(id) => { bury(id); say("Card buried until tomorrow."); }}
          onDelete={(id) => remove([id])}
          onBack={() => setView({ k: "deck", deck: view.deck })}
        />
      )}

      {view.k === "browse" && (
        <CardBrowse
          cards={all}
          decks={deckNames}
          startDeck={view.deck}
          now={now}
          onOpen={(id) => setSheet({ k: "edit", id })}
          onMove={(ids, deck) => changeMany(ids, () => ({ deck: cleanDeck(deck) }))}
          onSuspend={(ids, on) => changeMany(ids, () => ({ suspended: on }))}
          onForget={(ids) => changeMany(ids, (c) => resetSched(c))}
          onDelete={remove}
        />
      )}

      {sheet?.k === "add" && <CardEditor decks={deckNames} deck={sheet.deck} card={null} onAdd={async (list) => { const r = await add(list); if (r.made[0]) setDecks({ ...decks, last: r.made[0].deck }); return r.err; }} onClose={() => setSheet(null)} />}
      {sheet?.k === "edit" && editing && (
        <CardEditor
          decks={deckNames}
          deck={editing.deck}
          card={editing}
          now={now}
          onSave={(f) => { change(editing.id, f); setSheet(null); }}
          onSuspend={() => change(editing.id, { suspended: !editing.suspended })}
          onForget={() => change(editing.id, resetSched(editing))}
          onDelete={() => { remove([editing.id]); setSheet(null); }}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.k === "import" && <ImportSheet decks={deckNames} deck={sheet.deck} cards={all} onImport={add} onClose={() => setSheet(null)} onDone={(n) => { setSheet(null); say(`Imported ${n} ${n === 1 ? "card" : "cards"}.`); }} />}
      {sheet?.k === "make" && <MakeSheet decks={deckNames} deck={sheet.deck} onAdd={add} onClose={() => setSheet(null)} onDone={(n, d) => { setSheet(null); say(`Added ${n} cards to ${d}.`); openDeck(d); }} />}
      {sheet?.k === "newdeck" && <NewDeck names={names} onClose={() => setSheet(null)} onMake={(d) => { setDecks({ ...decks, extra: [...new Set(decks.extra.concat(d))], last: d }); setSheet(null); openDeck(d); }} />}
      {sheet?.k === "options" && (
        <DeckOptions
          deck={sheet.deck}
          names={names}
          count={all.filter((c) => inDeck(c.deck, sheet.deck)).length}
          limits={decks.limits[sheet.deck] || limitsFor(decks, sheet.deck)}
          onSave={(name, lim) => {
            const limits = { ...decks.limits };
            if (lim.newPerDay === DEFAULT_LIMITS.newPerDay && lim.revPerDay === DEFAULT_LIMITS.revPerDay) delete limits[sheet.deck];
            else limits[sheet.deck] = lim;
            const next = { ...decks, limits };
            setSheet(null);
            if (cleanDeck(name) !== sheet.deck) renameDeck(sheet.deck, name, next);
            else setDecks(next);
          }}
          onDelete={() => { deleteDeck(sheet.deck); setSheet(null); }}
          onClose={() => setSheet(null)}
        />
      )}
    </section>
  );
}

// ---------- small sheets ----------

function useEsc(onClose: () => void) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [onClose]);
}

function NewDeck({ names, onMake, onClose }: { names: string[]; onMake: (d: string) => void; onClose: () => void }) {
  const [name, setName] = useState("");
  useEsc(onClose);
  const d = cleanDeck(name);
  const taken = !!name.trim() && names.includes(d);
  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form className="sheet fksheet" role="dialog" aria-modal="true" aria-labelledby="ndTitle" onSubmit={(e) => { e.preventDefault(); if (name.trim() && !taken) onMake(d); }}>
        <div className="outhead"><h1 id="ndTitle">Create deck</h1><button type="button" className="x" aria-label="Close" onClick={onClose}>×</button></div>
        <label className="lbl" htmlFor="ndName">Name</label>
        <input className="field" id="ndName" autoFocus autoComplete="off" placeholder="e.g. MAT::Trigonometry" value={name} onChange={(e) => setName(e.target.value)} />
        <p className="note">Use :: to put a deck inside another one, like Anki: <b>English::Vocab</b> goes inside English.</p>
        {taken && <div className="msg warn">That deck already exists.</div>}
        <div className="ptbar"><button className="btn ghost" type="button" onClick={onClose}>Cancel</button><button className="btn" type="submit" disabled={!name.trim() || taken}>Create</button></div>
      </form>
    </div>
  );
}

function DeckOptions({ deck, names, count, limits, onSave, onDelete, onClose }: { deck: string; names: string[]; count: number; limits: { newPerDay: number; revPerDay: number }; onSave: (name: string, l: { newPerDay: number; revPerDay: number }) => void; onDelete: () => void; onClose: () => void }) {
  const [name, setName] = useState(deck);
  const [nw, setNw] = useState(String(limits.newPerDay));
  const [rv, setRv] = useState(String(limits.revPerDay));
  const [armed, arm] = useArmed();
  useEsc(onClose);
  const d = cleanDeck(name);
  const clash = d !== deck && names.includes(d) && !inDeck(d, deck);
  const toInt = (s: string, max: number) => Math.max(0, Math.min(max, Math.round(+s || 0)));
  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form className="sheet fksheet" role="dialog" aria-modal="true" aria-labelledby="doTitle" onSubmit={(e) => { e.preventDefault(); if (!clash && name.trim()) onSave(name, { newPerDay: toInt(nw, 9999), revPerDay: toInt(rv, 9999) }); }}>
        <div className="outhead"><h1 id="doTitle">Deck options</h1><button type="button" className="x" aria-label="Close" onClick={onClose}>×</button></div>
        <label className="lbl" htmlFor="doName">Name</label>
        <input className="field" id="doName" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
        {clash && <div className="msg warn">Another deck already has that name.</div>}
        <div className="fkgrid2">
          <div><label className="lbl" htmlFor="doNew">New cards a day</label><input className="field" id="doNew" type="number" min={0} inputMode="numeric" value={nw} onChange={(e) => setNw(e.target.value)} /></div>
          <div><label className="lbl" htmlFor="doRev">Maximum reviews a day</label><input className="field" id="doRev" type="number" min={0} inputMode="numeric" value={rv} onChange={(e) => setRv(e.target.value)} /></div>
        </div>
        <p className="note">Anki&apos;s defaults are 20 new and 200 reviews. Decks inside this one use these limits unless they have their own. Limits are kept on this device.</p>
        <div className="ptbar">
          <button className="linkbtn danger" type="button" style={{ marginRight: "auto" }} onClick={() => (armed ? onDelete() : arm())}>
            {armed ? `Tap again: ${count} ${count === 1 ? "card goes" : "cards go"} to Notion's trash` : "Delete deck"}
          </button>
          <button className="btn ghost" type="button" onClick={onClose}>Cancel</button>
          <button className="btn" type="submit" disabled={clash || !name.trim()}>Save</button>
        </div>
      </form>
    </div>
  );
}
