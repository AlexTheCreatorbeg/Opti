"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { claudeErr } from "@/lib/client";
import { addCards, loadCache, loadDecks, noteToCards, parseImport, saveCache, saveDecks, type NoteType, type Parsed } from "@/lib/cardSync";
import { KEYS, lsGet, lsSet } from "@/lib/storage";
import { deckCardsPrompt, synonymCardsPrompt } from "@/lib/prompts";
import { HINTS, cardSides, cleanDeck, clozeNumbers, deckTree, ivlLabel, synonymCard, type CardFields, type FlashCard, type HintStyle, type Synonym } from "@/lib/srs";
import type { Card } from "@/lib/types";
import Prose from "./Prose";
import { useArmed } from "./useArmed";

function useEsc(onClose: () => void, off = false) {
  useEffect(() => {
    if (off) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [onClose, off]);
}

function Sheet({ title, onClose, children, wide, busy }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean; busy?: boolean }) {
  useEsc(onClose, busy);
  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className={"sheet fksheet" + (wide ? " big" : "")} role="dialog" aria-modal="true" aria-label={title}>
        <div className="outhead"><h1>{title}</h1><button type="button" className="x" aria-label="Close" disabled={busy} onClick={onClose}>×</button></div>
        {children}
      </div>
    </div>
  );
}

function DeckField({ id, decks, value, onChange }: { id: string; decks: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <>
      <input className="field" id={id} list={id + "List"} autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} placeholder="Deck" />
      <datalist id={id + "List"}>{decks.map((d) => <option key={d} value={d} />)}</datalist>
    </>
  );
}

// ---------- Add and edit ----------

type EditorProps = { decks: string[]; deck: string; onClose: () => void } & (
  | { card: null; onAdd: (list: CardFields[]) => Promise<string>; now?: number }
  | { card: FlashCard; now: number; onSave: (f: CardFields) => void; onSuspend: () => void; onForget: () => void; onDelete: () => void }
);

type EdType = NoteType | "synonym";
const TYPES: [EdType, string][] = [["basic", "Basic"], ["reversed", "Basic + reversed"], ["cloze", "Cloze"], ["synonym", "Synonym (type it)"]];
const POS = ["adj", "noun", "verb", "adv", "phrasal verb", "idiom", "collocation"];

// Moves between the form's text fields from the keyboard. Fields carry data-f, in order.
// Tab and Shift+Tab step through them (skipping buttons), Enter in a one-line field goes
// on (and adds from the last one), Alt+1 to Alt+9 jump straight to a field.
function fieldKeys(e: React.KeyboardEvent, submit: () => void) {
  const t = e.target as HTMLElement;
  const form = e.currentTarget as HTMLElement;
  const fields = [...form.querySelectorAll<HTMLElement>("[data-f]")];
  const at = fields.indexOf(t);
  const go = (i: number) => { const f = fields[(i + fields.length) % fields.length]; f?.focus(); if (f instanceof HTMLInputElement || f instanceof HTMLTextAreaElement) f.select(); };
  if (e.altKey && !e.ctrlKey && /^[1-9]$/.test(e.key)) { e.preventDefault(); go(+e.key - 1); return true; }
  if (at < 0) return false;
  if (e.key === "Tab" && !e.ctrlKey && !e.altKey) { e.preventDefault(); go(at + (e.shiftKey ? -1 : 1)); return true; }
  if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey && t.tagName === "INPUT") {
    e.preventDefault();
    if (at === fields.length - 1 || t.dataset.last) submit(); else go(at + 1);
    return true;
  }
  return false;
}

function Num({ n }: { n: number }) {
  return <kbd className="fknum" title={`Alt+${n}`}>{n}</kbd>;
}

// Anki's Add window: card type, the fields, deck and tags. Ctrl+Enter adds and keeps
// the deck and tags for the next card. Editing a card uses the same form.
export function CardEditor(p: EditorProps) {
  const c = p.card;
  const [type, setTypeState] = useState<EdType>(() => (c ? (c.cloze ? "cloze" : "basic") : lsGet<EdType>(KEYS.cardType, "basic")));
  const [deck, setDeck] = useState(p.deck);
  const [front, setFront] = useState(c?.front || "");
  const [back, setBack] = useState(c?.back || "");
  const [answer, setAnswer] = useState(c?.answer || "");
  const [tags, setTags] = useState(c?.tags.join(" ") || "");
  const [syn, setSyn] = useState<Synonym>({ word: "", pos: "", synonyms: [], definition: "", example: "", tip: "" });
  const [synText, setSynText] = useState("");
  const [hint, setHintState] = useState<HintStyle>(() => lsGet<HintStyle>(KEYS.hint, "first"));
  const [look, setLook] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ t: string; bad: boolean } | null>(null);
  const [added, setAdded] = useState(0);
  const [delArmed, armDel] = useArmed();
  const formRef = useRef<HTMLDivElement>(null);
  const frontRef = useRef<HTMLTextAreaElement>(null);

  const cloze = type === "cloze";
  const synonym = type === "synonym" && !c;
  const ns = clozeNumbers(front);
  const tagList = tags.split(/[\s,]+/).filter(Boolean);
  const changed = !c || front !== c.front || back !== c.back || answer !== (c.answer || "") || cleanDeck(deck) !== c.deck || tagList.join(" ") !== c.tags.join(" ");
  const synCard = synonymCard({ ...syn, synonyms: synText.split(/[,;/]/) }, hint);
  const ready = synonym ? !!syn.word.trim() && !!synCard.front.trim() : !!front.trim();

  // After the re-render (and after the deck field's suggestion list lets go of focus).
  const focusFirst = () => setTimeout(() => formRef.current?.querySelector<HTMLElement>("[data-f]")?.focus(), 60);
  const setType = (t: EdType) => { setTypeState(t); lsSet(KEYS.cardType, t); setMsg(null); focusFirst(); };
  const setHint = (h: HintStyle) => { setHintState(h); lsSet(KEYS.hint, h); };
  const setS = (k: keyof Synonym) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setSyn({ ...syn, [k]: e.target.value });

  // Ctrl+Shift+C wraps the selection in the next cloze, like Anki.
  function wrapCloze(same = false) {
    const el = frontRef.current;
    if (!el) return;
    const n = same ? Math.max(1, ...ns) : (ns.length ? Math.max(...ns) : 0) + 1;
    const a = el.selectionStart, b = el.selectionEnd;
    const next = front.slice(0, a) + `{{c${n}::` + front.slice(a, b) + "}}" + front.slice(b);
    setFront(next);
    if (type !== "cloze") setType("cloze");
    requestAnimationFrame(() => { el.focus(); const at = a + `{{c${n}::`.length + (b - a); el.setSelectionRange(at, at); });
  }

  async function submit() {
    if (busy || !ready) return;
    if (cloze && !ns.length) return setMsg({ t: "A cloze card needs at least one {{c1::…}}. Select a word and press [...] or Ctrl+Shift+C.", bad: true });
    if (c) {
      if ("onSave" in p) p.onSave({ front, back, answer: answer.trim(), deck: cleanDeck(deck), tags: tagList, ...(c.cloze && !ns.includes(c.cloze) ? { cloze: ns[0] || 0 } : {}) });
      return;
    }
    if (!("onAdd" in p)) return;
    if (synonym && !synText.trim()) return setMsg({ t: "Add 2 or 3 synonyms, separated by commas.", bad: true });
    setBusy(true);
    setMsg(null);
    const list = synonym ? [{ ...synCard, deck: cleanDeck(deck), tags: tagList, cloze: 0 }] : noteToCards(type as NoteType, front, back, deck, tagList);
    const err = await p.onAdd(list);
    setBusy(false);
    if (err) return setMsg({ t: err, bad: true });
    setAdded((n) => n + list.length);
    setMsg({ t: synonym ? `Added ${syn.word.trim()} to ${cleanDeck(deck)}.` : `Added ${list.length === 1 ? "a card" : list.length + " cards"} to ${cleanDeck(deck)}.`, bad: false });
    setFront("");
    setBack("");
    setSyn({ word: "", pos: "", synonyms: [], definition: "", example: "", tip: "" });
    setSynText("");
    focusFirst();
  }

  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); return; }
    if (e.key.toLowerCase() === "c" && (e.ctrlKey || e.metaKey) && e.shiftKey) { e.preventDefault(); wrapCloze(e.altKey); return; }
    if (e.altKey && !e.ctrlKey && e.key.toLowerCase() === "t" && !c) { e.preventDefault(); setType(TYPES[(TYPES.findIndex(([k]) => k === type) + 1) % TYPES.length][0]); return; }
    if (e.altKey && !e.ctrlKey && e.key.toLowerCase() === "p") { e.preventDefault(); setLook((x) => !x); return; }
    fieldKeys(e, submit);
  };
  const sides = synonym ? { q: synCard.front, a: synCard.back } : cardSides({ front, back, cloze: cloze ? ns[0] || 1 : 0 });
  const lbl = (num: number, id: string, text: string) => <label className="lbl" htmlFor={id}><Num n={num} /> {text}</label>;
  const showAns = !!c && !!(c.answer || answer);
  const nContent = synonym ? 6 : showAns ? 3 : 2; // Tags and Deck come after these
  const nFields = nContent + 2;

  return (
    <Sheet title={c ? "Edit card" : "Add cards"} onClose={p.onClose} wide busy={busy}>
      <div className="fkform" onKeyDown={keys} ref={formRef}>
        {!c && (
          <div className="seg" role="radiogroup" aria-label="Card type (Alt+T)">
            {TYPES.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={type === k} tabIndex={-1} onClick={() => setType(k)}>{l}</button>)}
          </div>
        )}

        {synonym ? (
          <>
            <div className="fkgrid2 wide">
              <div>{lbl(1, "syWord", "Word you'll type")}<input className="field" id="syWord" data-f autoFocus autoComplete="off" spellCheck={false} value={syn.word} onChange={setS("word")} placeholder="pivotal" /></div>
              <div>
                {lbl(2, "syPos", "Part of speech")}
                <input className="field" id="syPos" data-f list="syPosList" autoComplete="off" value={syn.pos} onChange={setS("pos")} placeholder="adj" />
                <datalist id="syPosList">{POS.map((x) => <option key={x} value={x} />)}</datalist>
              </div>
            </div>
            <div>{lbl(3, "sySyn", "Synonyms (2–3, commas)")}<input className="field" id="sySyn" data-f autoComplete="off" value={synText} onChange={(e) => setSynText(e.target.value)} placeholder="crucial, key, central" /></div>
            <div>{lbl(4, "syDef", "Definition")}<input className="field" id="syDef" data-f autoComplete="off" value={syn.definition} onChange={setS("definition")} placeholder="of crucial importance in deciding how something develops" /></div>
            <div>{lbl(5, "syEx", "Example sentence")}<input className="field" id="syEx" data-f autoComplete="off" value={syn.example} onChange={setS("example")} placeholder="She played a pivotal role in the negotiations." /></div>
            <div>{lbl(6, "syTip", "Tip")}<input className="field" id="syTip" data-f autoComplete="off" value={syn.tip} onChange={setS("tip")} placeholder="Usually 'a pivotal role / moment in sth'" /></div>
            <div className="fkhintrow">
              <label className="lbl" htmlFor="syHint">Hint on the front</label>
              <select className="field" id="syHint" value={hint} onChange={(e) => setHint(e.target.value as HintStyle)}>{HINTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            </div>
            <div className="fksynpre"><span className="note">Front:</span> <Prose text={synCard.front || "*crucial, key, central (adj) · `p______`*"} /></div>
          </>
        ) : (
          <>
            <div>
              <div className="outhead">
                {lbl(1, "ceFront", cloze ? "Text" : "Front")}
                <button className="linkbtn" type="button" tabIndex={-1} onClick={() => wrapCloze()} title="Cloze deletion (Ctrl+Shift+C)">[...] cloze</button>
              </div>
              <textarea ref={frontRef} className="field area fkta" id="ceFront" data-f autoFocus value={front} onChange={(e) => setFront(e.target.value)} placeholder={cloze ? "Kauno pilis pastatyta {{c1::XIV}} amžiuje." : "Question, word or formula"} />
            </div>
            <div>
              {lbl(2, "ceBack", cloze ? "Extra (optional)" : "Back")}
              <textarea className="field area fkta" id="ceBack" data-f value={back} onChange={(e) => setBack(e.target.value)} placeholder={cloze ? "Shown under the answer" : "Answer"} />
            </div>
            {showAns ? (
              <div>{lbl(3, "ceAns", "Typed answer")}<input className="field" id="ceAns" data-f autoComplete="off" spellCheck={false} value={answer} onChange={(e) => setAnswer(e.target.value)} /></div>
            ) : null}
          </>
        )}

        <div className="fkgrid2">
          <div>{lbl(nContent + 1, "ceTags", "Tags")}<input className="field" id="ceTags" data-f autoComplete="off" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="space separated, e.g. c1 vbe" /></div>
          <div>
            {lbl(nContent + 2, "ceDeck", "Deck")}
            <input className="field" id="ceDeck" data-f data-last="1" list="ceDeckList" autoComplete="off" value={deck} onChange={(e) => setDeck(e.target.value)} placeholder="Deck" />
            <datalist id="ceDeckList">{p.decks.map((d) => <option key={d} value={d} />)}</datalist>
          </div>
        </div>

        <p className="note fkkeys">
          <kbd>Tab</kbd> next field · <kbd>Enter</kbd> next line field · <kbd>Alt</kbd>+<kbd>1</kbd>–<kbd>{nFields}</kbd> jump{!c && <> · <kbd>Alt</kbd>+<kbd>T</kbd> card type</>} · <kbd>Alt</kbd>+<kbd>P</kbd> preview · <kbd>Ctrl</kbd>+<kbd>Enter</kbd> {c ? "save" : "add"}
          {!synonym && <><br />Markdown and LaTeX work: **bold**, $x^2$. {cloze ? `Makes ${Math.max(1, ns.length)} ${ns.length === 1 ? "card" : "cards"}, one per cloze number.` : type === "reversed" ? "Makes 2 cards: front to back and back to front." : ""}</>}
        </p>

        <button className="linkbtn" type="button" tabIndex={-1} style={{ alignSelf: "flex-start", padding: 0 }} onClick={() => setLook(!look)}>{look ? "Hide preview" : "Preview"}</button>
        {look && (
          <div className="fkpreview">
            <div><h2>Question</h2><Prose text={sides.q || "*(empty)*"} /></div>
            <div><h2>Answer</h2><Prose text={sides.a || "*(empty)*"} /></div>
          </div>
        )}

        {c && (
          <p className="note fkinfo">
            {c.state === "new" ? "New card" : `${c.state[0].toUpperCase() + c.state.slice(1)} · interval ${ivlLabel(c.ivl * 86400000)} · ease ${Math.round(c.ease * 100)}% · ${c.reps} reviews · ${c.lapses} lapses`}
            {c.suspended ? " · suspended" : ""} · <a className="linkbtn" style={{ padding: 0 }} href={c.url} target="_blank" rel="noreferrer">Open in Notion</a>
          </p>
        )}
        {msg && <div className={"msg " + (msg.bad ? "bad" : "ok")} role="status">{msg.t}</div>}

        <div className="ptbar">
          {c && "onDelete" in p && (
            <div className="actions" style={{ marginRight: "auto" }}>
              <button className="btn ghost sm" type="button" onClick={p.onSuspend}>{c.suspended ? "Unsuspend" : "Suspend"}</button>
              <button className="btn ghost sm" type="button" disabled={c.state === "new"} onClick={p.onForget}>Forget</button>
              <button className="btn ghost sm fkdanger" type="button" onClick={() => (delArmed ? p.onDelete() : armDel())}>{delArmed ? "Tap again" : "Delete"}</button>
            </div>
          )}
          {!c && added > 0 && <span className="note" style={{ marginRight: "auto", alignSelf: "center" }}>{added} added</span>}
          <button className="btn ghost" type="button" disabled={busy} onClick={p.onClose}>{c || !added ? "Cancel" : "Done"}</button>
          <button className="btn" type="button" disabled={busy || !ready || !changed} onClick={submit}>{busy ? "Adding…" : c ? "Save" : "Add"}</button>
        </div>
      </div>
    </Sheet>
  );
}

// ---------- Import ----------

export function ImportSheet({ decks, deck: start, cards, onImport, onDone, onClose }: { decks: string[]; deck: string; cards: FlashCard[]; onImport: (list: CardFields[], onProgress: (n: number) => void) => Promise<{ made: FlashCard[]; err: string }>; onDone: (n: number) => void; onClose: () => void }) {
  const [text, setText] = useState("");
  const [deck, setDeck] = useState(start);
  const [skipDup, setSkipDup] = useState(true);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(0);
  const [err, setErr] = useState("");
  const [drag, setDrag] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const parsed: Parsed | null = useMemo(() => (text.trim() ? parseImport(text, deck) : null), [text, deck]);
  const have = useMemo(() => new Set(cards.map((c) => c.deck + "\u0000" + c.front.trim() + "\u0000" + c.cloze)), [cards]);
  const list = (parsed?.cards || []).filter((c) => !skipDup || !have.has(c.deck + "\u0000" + (c.front || "").trim() + "\u0000" + (c.cloze || 0)));
  const dups = (parsed?.cards.length || 0) - list.length;

  async function readFile(f: File | undefined) {
    if (!f) return;
    if (/\.(apkg|colpkg)$/i.test(f.name)) return setErr("That's an Anki package. In Anki, export the deck with File, Export, Notes in Plain Text (.txt), tick Include deck name, and import that file here.");
    if (f.size > 8 * 1024 * 1024) return setErr("That file is too big. Split the deck into smaller exports.");
    setErr("");
    setText(await f.text());
  }

  async function run() {
    if (!list.length || busy) return;
    setBusy(true);
    setErr("");
    const r = await onImport(list, setDone);
    setBusy(false);
    if (r.err) return setErr(`${r.err} ${r.made.length} of ${list.length} were imported; importing again skips those.`);
    onDone(r.made.length);
  }

  return (
    <Sheet title="Import cards" onClose={onClose} wide busy={busy}>
      <div className="fkform">
        <p className="note">From Anki: File, Export, <b>Notes in Plain Text</b> (tick Include deck name and Include tags). From Quizlet: Export with tab between term and definition. Or paste lines like <code>front;back</code>.</p>
        <div
          className={"dropzone fkdrop" + (drag ? " on" : "")}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); readFile(e.dataTransfer.files?.[0]); }}
        >
          <b>Drop a .txt or .csv file</b>
          <input ref={fileRef} type="file" accept=".txt,.csv,.tsv,text/plain,text/csv" hidden onChange={(e) => { readFile(e.target.files?.[0]); e.target.value = ""; }} />
          <button className="btn ghost sm" type="button" onClick={() => fileRef.current?.click()}>Choose file</button>
        </div>
        <textarea className="field area" aria-label="Cards to import" placeholder={"or paste here, one card a line:\nfotosintezė\tprocess where plants make food from light\nmitochondrija\tthe cell's power station"} value={text} onChange={(e) => setText(e.target.value)} />
        <div>
          <label className="lbl" htmlFor="imDeck">Deck {parsed && parsed.decks.length > 1 ? "(for lines without one)" : ""}</label>
          <DeckField id="imDeck" decks={decks} value={deck} onChange={setDeck} />
        </div>
        <label className="fkcheck"><input type="checkbox" checked={skipDup} onChange={(e) => setSkipDup(e.target.checked)} /> Skip cards already in the same deck</label>
        {parsed && (
          <div className="fkparsed">
            <p className="note">
              <b>{list.length}</b> {list.length === 1 ? "card" : "cards"} to import
              {parsed.decks.length > 1 ? ` into ${parsed.decks.length} decks` : ` into ${parsed.decks[0] || cleanDeck(deck)}`}
              {dups ? `, ${dups} already there` : ""}{parsed.skipped ? `, ${parsed.skipped} empty lines skipped` : ""}.
              {list.length > 150 ? ` Notion takes about ${Math.ceil(list.length / 3 / 60)} min for this many.` : ""}
            </p>
            <ol className="fksample">
              {list.slice(0, 4).map((c, i) => <li key={i}><b>{(c.front || "").slice(0, 90)}</b><span>{(c.back || "").slice(0, 90)}</span></li>)}
            </ol>
          </div>
        )}
        {busy && <div className="status"><span className="spin" aria-hidden="true" /><span>Saving to Notion… {done} of {list.length}</span></div>}
        {err && <div className="msg bad" role="alert">{err}</div>}
        <div className="ptbar">
          <button className="btn ghost" type="button" disabled={busy} onClick={onClose}>Cancel</button>
          <button className="btn" type="button" disabled={busy || !list.length} onClick={run}>{busy ? "Importing…" : `Import ${list.length || ""}`}</button>
        </div>
      </div>
    </Sheet>
  );
}

// ---------- Make with Claude ----------

export function MakeSheet({ decks, deck: start, onAdd, onDone, onClose }: { decks: string[]; deck: string; onAdd: (list: CardFields[]) => Promise<{ made: FlashCard[]; err: string }>; onDone: (n: number, deck: string) => void; onClose: () => void }) {
  const [topic, setTopic] = useState("");
  const [deck, setDeck] = useState(start);
  const [lang, setLang] = useState<"lt" | "en">("lt");
  const [count, setCount] = useState(15);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [cards, setCards] = useState<(Card & { answer?: string })[] | null>(null);
  const [kind, setKindState] = useState<"qa" | "synonym">(() => (lsGet<string>(KEYS.cardType, "basic") === "synonym" ? "synonym" : "qa"));
  const ctl = useRef<AbortController | null>(null);
  const syn = kind === "synonym";
  const setKind = (k: "qa" | "synonym") => { setKindState(k); if (k === "synonym") setLang("en"); };

  async function make() {
    if (!topic.trim() || busy) return;
    setBusy("Claude is writing your cards…");
    setErr("");
    ctl.current = new AbortController();
    try {
      const r = await fetch("/api/claude/json", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(syn ? { kind: "synonyms", prompt: synonymCardsPrompt(topic, count) } : { kind: "cards", prompt: deckCardsPrompt(topic, lang, count) }), signal: ctl.current.signal });
      if (r.status === 401) location.replace("/login");
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(claudeErr(j.code));
      const list = Array.isArray(j.data?.cards) ? j.data.cards : [];
      const hint = lsGet<HintStyle>(KEYS.hint, "first");
      const got = syn
        ? (list as Synonym[]).filter((x) => x && x.word && x.synonyms?.length).map((x) => { const sc = synonymCard(x, hint); return { q: sc.front, a: sc.back, answer: sc.answer }; })
        : (list as Card[]).filter((c) => c && c.q && c.a);
      if (!got.length) throw new Error("Claude made no cards from this. Add more detail and try again.");
      setCards(got);
      if (deck === start && j.data.title && start === "Default") setDeck(j.data.title);
    } catch (e) {
      if ((e as Error).name !== "AbortError") setErr((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function save() {
    if (!cards?.length || busy) return;
    setBusy("Saving to Notion…");
    const d = cleanDeck(deck);
    const r = await onAdd(cards.map((c) => ({ front: c.q, back: c.a, ...(c.answer ? { answer: c.answer } : {}), deck: d, tags: syn ? ["claude", "synonym"] : ["claude"], cloze: 0 })));
    setBusy("");
    if (r.err) return setErr(r.err);
    onDone(r.made.length, d);
  }

  return (
    <Sheet title="Make cards with Claude" onClose={() => { ctl.current?.abort(); onClose(); }} wide busy={busy === "Saving to Notion…"}>
      <div className="fkform">
        {!cards ? (
          <>
            <div className="seg" role="radiogroup" aria-label="Kind of cards">
              <button type="button" role="radio" aria-checked={!syn} onClick={() => setKind("qa")}>Question and answer</button>
              <button type="button" role="radio" aria-checked={syn} onClick={() => setKind("synonym")}>Synonym cards (type the word)</button>
            </div>
            <div>
              <label className="lbl" htmlFor="mkTopic">{syn ? "Words, or a topic or text to pick words from" : "Topic or notes"}</label>
              <textarea className="field area" id="mkTopic" autoFocus value={topic} onChange={(e) => setTopic(e.target.value)} placeholder={syn ? "pivotal, mitigate, ubiquitous, come up with\n\nor: environment and climate change" : "e.g. Trigonometric identities, or paste a page of your notes"} onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); make(); } }} />
            </div>
            <div className="fkgrid2">
              {syn ? <p className="note" style={{ alignSelf: "end" }}>Each card: 2-3 synonyms, part of speech and a hint on the front; you type the word; the back has its meaning, an example and a tip.</p> : <div>
                <span className="lbl">Language</span>
                <div className="seg" role="radiogroup" aria-label="Language">
                  <button type="button" role="radio" aria-checked={lang === "lt"} onClick={() => setLang("lt")}>Lithuanian</button>
                  <button type="button" role="radio" aria-checked={lang === "en"} onClick={() => setLang("en")}>English</button>
                </div>
              </div>}
              <div>
                <label className="lbl" htmlFor="mkCount">How many</label>
                <select className="field" id="mkCount" value={count} onChange={(e) => setCount(+e.target.value)}>{[10, 15, 25, 40].map((n) => <option key={n} value={n}>About {n}</option>)}</select>
              </div>
            </div>
          </>
        ) : (
          <>
            <p className="note">{cards.length} cards. Remove any you don&apos;t want, then add them.</p>
            <ol className="fkmade">
              {cards.map((c, i) => (
                <li key={i}>
                  <div><Prose text={c.q} /><div className="fkmadea"><Prose text={c.a} /></div></div>
                  <button type="button" className="x" aria-label={"Remove card " + (i + 1)} onClick={() => setCards(cards.filter((_x, k) => k !== i))}>×</button>
                </li>
              ))}
            </ol>
          </>
        )}
        <div><label className="lbl" htmlFor="mkDeck">Deck</label><DeckField id="mkDeck" decks={decks} value={deck} onChange={setDeck} /></div>
        {busy && <div className="status"><span className="spin" aria-hidden="true" /><span>{busy}</span></div>}
        {err && <div className="msg bad" role="alert">{err}</div>}
        <div className="ptbar">
          {cards && <button className="btn ghost" type="button" style={{ marginRight: "auto" }} disabled={!!busy} onClick={() => setCards(null)}>Back</button>}
          <button className="btn ghost" type="button" onClick={() => { ctl.current?.abort(); onClose(); }}>Cancel</button>
          {!cards
            ? <button className="btn" type="button" disabled={!!busy || !topic.trim()} onClick={make}>Make cards</button>
            : <button className="btn" type="button" disabled={!!busy || !cards.length || !deck.trim()} onClick={save}>Add {cards.length} cards</button>}
        </div>
      </div>
    </Sheet>
  );
}

// ---------- Save flashcards made on the Subjects tab into a deck ----------

export function SaveToDeck({ cards, deck: start, onClose }: { cards: Card[]; deck: string; onClose: () => void }) {
  const decks = useMemo(() => {
    const d = loadDecks();
    return deckTree((loadCache() || []).map((c) => c.deck).concat(d.extra));
  }, []);
  const [deck, setDeck] = useState(start);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ t: string; bad: boolean } | null>(null);

  async function save() {
    if (busy || !deck.trim()) return;
    setBusy(true);
    const d = cleanDeck(deck);
    const r = await addCards(cards.map((c) => ({ front: c.q, back: c.a, deck: d, tags: [], cloze: 0 })));
    setBusy(false);
    if (r.made.length) {
      saveCache((loadCache() || []).concat(r.made));
      saveDecks({ ...loadDecks(), last: d });
    }
    setMsg(r.err ? { t: r.err, bad: true } : { t: `Added ${r.made.length} cards to ${d}. Study them under Flashcards on the Revise tab.`, bad: false });
  }

  return (
    <Sheet title="Add to a flashcard deck" onClose={onClose} busy={busy}>
      <div className="fkform">
        <p className="note">{cards.length} cards go into the deck, as new cards for spaced repetition.</p>
        <div><label className="lbl" htmlFor="sdDeck">Deck</label><DeckField id="sdDeck" decks={decks} value={deck} onChange={setDeck} /></div>
        {msg && <div className={"msg " + (msg.bad ? "bad" : "ok")} role="status">{msg.t}</div>}
        <div className="ptbar">
          <button className="btn ghost" type="button" disabled={busy} onClick={onClose}>{msg && !msg.bad ? "Close" : "Cancel"}</button>
          {!(msg && !msg.bad) && <button className="btn" type="button" disabled={busy || !deck.trim()} onClick={save}>{busy ? "Adding…" : "Add cards"}</button>}
        </div>
      </div>
    </Sheet>
  );
}
