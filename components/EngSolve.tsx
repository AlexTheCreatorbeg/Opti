"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { claudeErr, painter, readStream } from "@/lib/client";
import { addCards, loadCache, loadDecks, saveCache, saveDecks } from "@/lib/cardSync";
import { ENG_KEYS, ENG_SKILLS, EMPTY_DRAFT, ESSAY_PARTS, VOCAB_DECK, cleanCheck, essayCheckPrompt, essayPlanPrompt, words, type EngDraft, type EngSkill, type EngVocab, type EssayCheck, type EssayPart } from "@/lib/engSolve";
import { photoError, readPhoto } from "@/lib/photos";
import { READING_TOPICS, wordCardsPrompt } from "@/lib/prompts";
import { LETTERS, VBE_KINDS, allText, answerLabel, buildPart, emptyTest, instructions, isTest, itemNo, score, vbePrompt, type Bit, type VbeKind, type VbePart, type VbeTest } from "@/lib/vbeReading";
import { cleanDeck, typedDiff, typedRight } from "@/lib/srs";
import { lsGet, lsSet } from "@/lib/storage";
import type { Photo } from "@/lib/types";
import { POS_SHORT, WORD_KINDS, wordCard, type WordItem, type WordKind } from "@/lib/wordCards";
import Prose from "./Prose";
import TutorChat from "./TutorChat";
import { useArmed } from "./useArmed";

// English Solve: one window with four skills. Vocabulary, Reading and Writing happen here;
// Exercises hands the material to the general Solve workspace.

const MAX_TEXT = 30000;
const MAX_PHOTOS = 6;
const media = (p: Photo[]) => p.map((x) => ({ data: x.data, mediaType: x.mediaType }));

export interface EngSolveProps {
  start: EngSkill;
  photos: Photo[]; // photos attached on the subject panel, offered to each skill
  homework: string; // what Exercises solves when nothing is added here
  claudeOk: boolean;
  onTimer: (label: string) => void;
  onStudy: (deck: string) => void;
  onExercises: (mat: { text: string; photos: Photo[] } | null, note: string) => void;
  onClose: () => void;
}

// ---------- the material box: text, a .txt file or photos ----------

function MaterialBox({ id, label, placeholder, text, setText, photos, setPhotos, rows = 6 }: {
  id: string; label: string; placeholder: string; text: string; setText: (t: string) => void; photos: Photo[]; setPhotos: (p: Photo[]) => void; rows?: number;
}) {
  const [drag, setDrag] = useState(false);
  const [err, setErr] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  async function add(files: File[], dropped = "") {
    setErr("");
    let pics = photos;
    let t = text;
    for (const f of files) {
      if (f.type.startsWith("image/")) {
        if (pics.length >= MAX_PHOTOS) { setErr(`Up to ${MAX_PHOTOS} photos at a time.`); continue; }
        try { pics = pics.concat(await readPhoto(f)); } catch (e) { setErr(photoError(e)); }
      } else if (f.type.startsWith("text/") || /\.(txt|md)$/i.test(f.name)) {
        t = ((t.trim() ? t.trimEnd() + "\n\n" : "") + (await f.text()).trim()).slice(0, MAX_TEXT);
      } else setErr("Opti reads photos and .txt files. For a PDF or Word file, copy the text and paste it in.");
    }
    if (!files.length && dropped.trim()) t = ((t.trim() ? t.trimEnd() + "\n\n" : "") + dropped.trim()).slice(0, MAX_TEXT);
    if (pics !== photos) setPhotos(pics);
    if (t !== text) setText(t);
  }
  return (
    <div
      className={"enbox" + (drag ? " drag" : "")}
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false); }}
      onDrop={(e) => { e.preventDefault(); setDrag(false); add(Array.from(e.dataTransfer.files || []), e.dataTransfer.getData("text/plain")); }}
    >
      <div className="enboxhead">
        <label className="lbl" htmlFor={id}>{label}</label>
        <input ref={fileRef} type="file" multiple accept="image/*,.txt,.md,text/plain" hidden onChange={(e) => { add(Array.from(e.target.files || [])); e.target.value = ""; }} />
        <button className="btn ghost sm" type="button" onClick={() => fileRef.current?.click()}>Add photo or file</button>
      </div>
      <textarea
        className="field area"
        id={id}
        rows={rows}
        placeholder={placeholder}
        value={text}
        maxLength={MAX_TEXT}
        onChange={(e) => setText(e.target.value)}
        onPaste={(e) => { const imgs = Array.from(e.clipboardData.files || []).filter((f) => f.type.startsWith("image/")); if (imgs.length) { e.preventDefault(); add(imgs); } }}
      />
      {photos.length > 0 && (
        <ul className="thumbs" aria-label="Photos">
          {photos.map((p, i) => (
            <li key={i}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.preview} alt={`Photo ${i + 1}`} />
              <button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => setPhotos(photos.filter((_, k) => k !== i))}>×</button>
            </li>
          ))}
        </ul>
      )}
      <p className="note">{text.trim() || photos.length ? `Using ${[text.trim() ? `${words(text)} words of text` : "", photos.length ? `${photos.length} ${photos.length === 1 ? "photo" : "photos"}` : ""].filter(Boolean).join(" and ")}.` : "Paste text, drop a photo or a .txt file here, or paste a screenshot."}</p>
      {err && <div className="msg bad" role="alert">{err}</div>}
    </div>
  );
}

function Busy({ text, onStop }: { text: string; onStop?: () => void }) {
  return <div className="status"><span className="spin" aria-hidden="true" /><span>{text}</span>{onStop && <button className="linkbtn" type="button" onClick={onStop}>Stop</button>}</div>;
}

async function postJsonAnswer(body: object, signal: AbortSignal) {
  const r = await fetch("/api/claude/json", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  if (r.status === 401) location.replace("/login");
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(claudeErr(j.code));
  return j.data;
}

// ---------- Vocabulary ----------

// The cards in the vocabulary deck, and how many of them are waiting today.
function vocabDue() {
  const now = Date.now();
  const mine = (loadCache() || []).filter((c) => (c.deck === VOCAB_DECK || c.deck.startsWith(VOCAB_DECK + "::")) && !c.suspended);
  return { total: mine.length, due: mine.filter((c) => c.state === "new" || c.due <= now).length };
}

// The kinds a word is asked in during practice, in turn: each word comes up a different way.
const ROUND: WordKind[] = ["definition", "gap", "translation", "synonym"];

function Recall({ list, onDone }: { list: WordItem[]; onDone: (first: number) => void }) {
  const [queue, setQueue] = useState(() => list.map((_, i) => i));
  const [missed, setMissed] = useState<Set<number>>(new Set());
  const [typed, setTyped] = useState("");
  const [shown, setShown] = useState<null | "right" | "wrong">(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const i = queue[0];
  const w = list[i];
  const kind = ROUND[i % ROUND.length];
  const card = useMemo(() => (w ? wordCard(w, kind, "first") : null), [w, kind]);
  useEffect(() => { if (!shown) inputRef.current?.focus(); }, [i, shown]);
  if (!w || !card) return null;
  const done = list.length - new Set(queue).size;

  function check(giveUp = false) {
    if (shown) return;
    const ok = !giveUp && typedRight(typed, card!.answer);
    setShown(ok ? "right" : "wrong");
    if (!ok) setMissed((m) => new Set(m).add(i));
  }
  function next() {
    // A missed word comes back three cards later, until it is typed right.
    const rest = queue.slice(1);
    const q = shown === "wrong" ? rest.slice(0, 3).concat(i, rest.slice(3)) : rest;
    setTyped("");
    setShown(null);
    if (!q.length) return onDone(list.length - missed.size);
    setQueue(q);
  }
  return (
    <div className="enrecall" onKeyDown={(e) => { if (e.key === "Enter" && shown) { e.preventDefault(); next(); } }}>
      <div className="enrechead">
        <span className="eyebrow">Active recall · {WORD_KINDS.find((k) => k.key === kind)!.name}</span>
        <span className="note">{done} of {list.length} learned</span>
      </div>
      <div className="enbar" aria-hidden="true"><i style={{ width: (done / list.length) * 100 + "%" }} /></div>
      <div className="fc"><Prose text={card.front} /></div>
      <form onSubmit={(e) => { e.preventDefault(); if (shown) next(); else check(); }} className="enrecrow">
        <input ref={inputRef} className={"field" + (shown ? " " + shown : "")} aria-label="Type the word" placeholder="Type the English word…" value={typed} readOnly={!!shown} autoComplete="off" autoCapitalize="off" spellCheck={false} onChange={(e) => setTyped(e.target.value)} />
        {shown ? <button className="btn" type="submit">Next</button> : <><button className="btn" type="submit" disabled={!typed.trim()}>Check</button><button className="btn ghost" type="button" onClick={() => check(true)}>Show</button></>}
      </form>
      {shown && (
        <div className={"enresult " + shown}>
          <b>{shown === "right" ? "Right!" : typed.trim() ? <>Not quite: {typedDiff(typed, card.answer).map((c, k) => <span key={k} className={c.ok ? "" : "bad"}>{c.ch}</span>)}</> : "The word was:"}</b>
          <Prose text={card.back} />
          {shown === "wrong" && <p className="note">This word comes back in a moment.</p>}
        </div>
      )}
    </div>
  );
}

function Vocab({ start, photos: given, claudeOk, onTimer, onStudy }: { start: { text: string; go: number } | null; photos: Photo[]; claudeOk: boolean; onTimer: (l: string) => void; onStudy: (d: string) => void }) {
  const [text, setText] = useState(start?.text || "");
  const [photos, setPhotos] = useState<Photo[]>(start ? [] : given);
  const [set, setSet] = useState<EngVocab | null>(() => lsGet<EngVocab | null>(ENG_KEYS.vocab, null));
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [mode, setMode] = useState<"list" | "recall" | "done">("list");
  const [first, setFirst] = useState(0);
  const [kind, setKind] = useState<WordKind>("gap");
  const [deck, setDeck] = useState("");
  const [saved, setSaved] = useState("");
  const ctl = useRef<AbortController | null>(null);
  const [due, setDue] = useState(vocabDue);
  async function run(t = text, pics = photos) {
    if (busy) return;
    if (!claudeOk) return setErr(claudeErr("no_key"));
    if (!t.trim() && !pics.length) return setErr("Add some English material first: a text, a word list or a photo of the page.");
    setErr(""); setSaved(""); setMode("list");
    setBusy(pics.length ? "Reading your material and picking the words to learn…" : "Picking the words to learn…");
    onTimer("Vocabulary");
    ctl.current = new AbortController();
    try {
      const d = await postJsonAnswer({ kind: "words", prompt: wordCardsPrompt(t, "gap", 15, pics.length), images: media(pics) }, ctl.current.signal);
      const list = (Array.isArray(d?.cards) ? d.cards : []).filter((x: WordItem) => x && x.word && x.definition) as WordItem[];
      if (!list.length) throw new Error("Claude found no words to learn in this. Try a longer or harder text.");
      const v = { title: String(d.title || "Words").slice(0, 60), words: list };
      setSet(v);
      setDeck("");
      lsSet(ENG_KEYS.vocab, v);
    } catch (e) {
      if ((e as Error).name !== "AbortError") setErr((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  // Learn its words from a reading: the text arrives and Opti starts at once.
  // eslint-disable-next-line react-hooks/set-state-in-effect, react-hooks/exhaustive-deps
  useEffect(() => { if (start?.text) run(start.text, []); }, []);
  useEffect(() => () => ctl.current?.abort(), []);

  const deckName = deck || (set ? VOCAB_DECK + "::" + set.title : VOCAB_DECK);
  async function save() {
    if (!set || busy) return;
    const d = cleanDeck(deckName);
    setBusy("Saving to your flashcards in Notion…"); setErr("");
    const r = await addCards(set.words.map((w) => { const c = wordCard(w, kind, "first"); return { front: c.front, back: c.back, answer: c.answer, deck: d, tags: ["english", "vocab", kind, ...(POS_SHORT[w.pos] ? [w.pos] : [])], cloze: 0 }; }));
    setBusy("");
    if (r.made.length) { saveCache((loadCache() || []).concat(r.made)); saveDecks({ ...loadDecks(), last: d }); setDue(vocabDue()); }
    if (r.err) return setErr(r.err);
    setSaved(d);
  }

  return (
    <div className="enpane">
      <div className="engrid">
        <div className="encol">
          <p className="note enintro">Add an English text, a word list or a photo of the page. Opti picks the words worth learning. Then you practise them by typing each word from memory (active recall), and save them to Flashcards so they come back right before you forget them.</p>
          <MaterialBox id="enVocab" label="Your material" placeholder={"A text, an article, or a list of words:\n\npivotal, mitigate, come up with…"} text={text} setText={setText} photos={photos} setPhotos={setPhotos} />
          <div className="enrow">
            <button className="btn" type="button" disabled={!!busy || (!text.trim() && !photos.length)} onClick={() => run()}>Find the words</button>
            {due.total > 0 && <button className="btn ghost" type="button" onClick={() => onStudy(VOCAB_DECK)}>Review my vocab deck{due.due ? ` · ${due.due} to do` : ""}</button>}
          </div>
          {busy && <Busy text={busy} onStop={busy.startsWith("Saving") ? undefined : () => ctl.current?.abort()} />}
          {err && <div className="msg bad" role="alert">{err}</div>}
        </div>
        <div className="encol">
          {!set ? (
            <div className="enempty"><b>No words yet</b><span className="note">Your words show up here, ready to practise.</span></div>
          ) : mode === "recall" ? (
            <>
              <Recall key={set.title + set.words.length} list={set.words} onDone={(n) => { setFirst(n); setMode("done"); }} />
              <button className="linkbtn" type="button" style={{ alignSelf: "flex-start" }} onClick={() => setMode("list")}>Back to the word list</button>
            </>
          ) : (
            <>
              <div className="enhead">
                <h2>{set.title} <span className="note">· {set.words.length} words</span></h2>
                <button className="btn" type="button" onClick={() => setMode("recall")}>{mode === "done" ? "Practise again" : "Practise now"}</button>
              </div>
              {mode === "done" && <div className="msg ok" role="status">Done! You knew {first} of {set.words.length} on the first try. Save them to Flashcards so Opti asks them again in a few days.</div>}
              <div className="ensave">
                <b>Keep them in Flashcards</b>
                <div className="enrow">
                  <select className="field" aria-label="Card type" value={kind} onChange={(e) => setKind(e.target.value as WordKind)}>
                    {WORD_KINDS.map((k) => <option key={k.key} value={k.key}>{k.name}: {k.desc.toLowerCase()}</option>)}
                  </select>
                  <input className="field" aria-label="Deck" value={deckName} onChange={(e) => setDeck(e.target.value)} />
                  {saved ? <button className="btn" type="button" onClick={() => onStudy(saved)}>Study now</button> : <button className="btn" type="button" disabled={!!busy} onClick={save}>Save {set.words.length} cards</button>}
                </div>
                {saved && <p className="note">Saved to {saved}. You type each word when it comes up, and the cards come back on the Revise tab.</p>}
              </div>
              <ol className="enwords">
                {set.words.map((w, i) => (
                  <li key={i}>
                    <div><b>{w.word}</b> <span className="pos">{POS_SHORT[w.pos] || w.pos}</span></div>
                    <div>{w.definition}</div>
                    {w.lt && <div className="vlt">LT: {w.lt}</div>}
                    {w.example && <div className="vex">{w.example}</div>}
                    {w.tip && <div className="note">Tip: {w.tip}</div>}
                  </li>
                ))}
              </ol>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------- Reading: a VBE reading paper, made at once ----------

// A test is kept when it was started and not yet checked; otherwise opening Reading makes a new one.
const inProgress = (t: VbeTest | null) => !!t && !t.checked && t.picks.some((r) => r.some((c) => c !== null));

function Reading({ claudeOk, onTimer, onWords }: { claudeOk: boolean; onTimer: (l: string) => void; onWords: (text: string) => void }) {
  const [test, setTestState] = useState<VbeTest | null>(() => { const t = lsGet<unknown>(ENG_KEYS.reading, null); return isTest(t) && t.parts.every(Boolean) ? t : null; });
  const [busy, setBusy] = useState(false);
  const [errs, setErrs] = useState<string[]>(["", "", "", ""]);
  const ctl = useRef<AbortController | null>(null);
  const setTest = (f: (t: VbeTest) => VbeTest) => setTestState((t) => { if (!t) return t; const n = f(t); if (n.parts.every(Boolean)) lsSet(ENG_KEYS.reading, n); return n; });

  async function makePart(k: number, kind: VbeKind, topic: string, signal: AbortSignal) {
    for (let tries = 0; ; tries++) {
      try {
        const part = buildPart(kind, await postJsonAnswer({ kind: "vbe", section: kind, prompt: vbePrompt(kind, topic) }, signal));
        setTest((t) => ({ ...t, parts: t.parts.map((p, i) => (i === k ? part : p)) }));
        return;
      } catch (e) {
        if (signal.aborted) return;
        // A part in the wrong shape is written again once.
        if (tries < 1 && e instanceof Error && /wrong shape/.test(e.message)) continue;
        setErrs((x) => x.map((v, i) => (i === k ? (e instanceof Error ? e.message : String(e)) : v)));
        return;
      }
    }
  }

  async function run() {
    if (!claudeOk) { setErrs([claudeErr("no_key"), "", "", ""]); return; }
    ctl.current?.abort();
    const c = (ctl.current = new AbortController());
    setErrs(["", "", "", ""]);
    setTestState(emptyTest());
    setBusy(true);
    onTimer("Reading");
    // Four different topics, so the paper feels like a real one.
    const topics = [...READING_TOPICS].sort(() => Math.random() - 0.5).slice(0, 4);
    await Promise.all(VBE_KINDS.map((kind, k) => makePart(k, kind, topics[k], c.signal)));
    if (!c.signal.aborted) setBusy(false);
  }

  // Opening Reading makes a new paper straight away, unless one is half done.
  useEffect(() => {
    if (!inProgress(test)) run();
    return () => ctl.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pick = (k: number, i: number, v: number | null) => setTest((t) => (t.checked ? t : { ...t, picks: t.picks.map((r, a) => (a === k ? r.map((c, b) => (b === i ? v : c)) : r)) }));
  const ready = !!test && test.parts.every(Boolean);
  const answered = test ? test.picks.flat().filter((c) => c !== null).length : 0;
  const sc = test ? score(test) : null;

  return (
    <div className="enpane vbe">
      <div className="vbetop">
        <div>
          <h2 className="vbeh">Reading · VBE practice paper</h2>
          <p className="note">4 parts, 20 points. Choose your answers, then press Check answers at the end. {busy ? "Each part shows up as soon as it is written." : ""}</p>
        </div>
        <div className="enrow">
          {ready && !busy && <button className="btn ghost sm" type="button" onClick={() => onWords(allText(test!))}>Learn its words</button>}
          <button className="btn ghost sm" type="button" disabled={busy} onClick={run}>New test</button>
        </div>
      </div>
      {test?.checked && sc && (
        <div className="vbescore" role="status">
          <b>{sc.total} / 20</b>
          <span>{sc.per.map((n, k) => `Part ${k + 1}: ${n}/5`).join(" · ")}</span>
        </div>
      )}
      {test && test.parts.map((p, k) => (
        p ? <VbePartView key={k} k={k} p={p} picks={test.picks[k]} checked={test.checked} points={sc?.per[k] || 0} onPick={(i, v) => pick(k, i, v)} />
          : (
            <section key={k} className="vbepart">
              <h3>Part {k + 1}</h3>
              {errs[k] ? (
                <div className="msg bad" role="alert">{errs[k]} <button className="linkbtn" type="button" onClick={() => { setErrs((x) => x.map((v, i) => (i === k ? "" : v))); makePart(k, VBE_KINDS[k], READING_TOPICS[Math.floor(Math.random() * READING_TOPICS.length)], (ctl.current ||= new AbortController()).signal); }}>Try again</button></div>
              ) : <Busy text={["Writing the text and its headings…", "Writing the text and its questions…", "Writing the text and taking sentences out…", "Writing the article and its summary…"][k]} />}
            </section>
          )
      ))}
      {ready && (
        <div className="vbefoot">
          {!test!.checked ? (
            <>
              <span className="note">{answered} of 20 answered</span>
              <button className="btn" type="button" onClick={() => setTest((t) => ({ ...t, checked: true }))}>Check answers</button>
            </>
          ) : (
            <>
              <span className="note">You got {sc!.total} of 20. Wrong answers show the right one and why.</span>
              <button className="btn" type="button" onClick={run}>New test</button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// A dropdown answer, like the exam's: a letter, or a word for the summary.
function Pick({ id, label, opts, value, right, checked, onPick, example }: {
  id: string; label: string; opts: string[]; value: number | null; right: number; checked: boolean; onPick?: (v: number | null) => void; example?: boolean;
}) {
  const mark = example ? "" : checked ? (value === right ? " right" : " wrong") : "";
  return (
    <select id={id} aria-label={label} className={"field vbesel" + mark} disabled={example || checked} value={example ? right : value ?? ""} onChange={(e) => onPick?.(e.target.value === "" ? null : Number(e.target.value))}>
      {!example && <option value="">…</option>}
      {opts.map((o, i) => <option key={i} value={i}>{o}</option>)}
    </select>
  );
}

function VbePartView({ k, p, picks, checked, points, onPick }: { k: number; p: VbePart; picks: (number | null)[]; checked: boolean; points: number; onPick: (i: number, v: number | null) => void }) {
  const no = (i: number) => itemNo(k, i - 1); // i: 1–5 within the part
  const sel = (gap: number, opts: string[]) => (
    <span className="vbegap">
      <b>({gap === 0 ? 0 : no(gap)})</b>
      <Pick id={`vbe${k}-${gap}`} label={gap === 0 ? "Example 0" : `Question ${no(gap)}`} opts={opts} value={gap === 0 ? 0 : picks[gap - 1]} right={p.key[gap]} checked={checked} example={gap === 0} onPick={(v) => onPick(gap - 1, v)} />
    </span>
  );
  const bits = (b: Bit[], opts: (g: number) => string[]) => b.map((x, i) => (typeof x === "string" ? <span key={i}>{x}</span> : <span key={i}>{sel(x.gap, opts(x.gap))}</span>));
  const list = (items: string[]) => (
    <ol className="vbelist">
      {items.map((t, i) => <li key={i} className={i === 0 ? "ex" : ""}><b>{LETTERS[i]}</b><span>{t}</span></li>)}
    </ol>
  );

  return (
    <section className="vbepart" aria-labelledby={`vbeP${k}`}>
      <div className="vbephead">
        <h3 id={`vbeP${k}`}>Part {k + 1}</h3>
        {checked && <span className={"pill" + (points === 5 ? " done" : "")}>{points} / 5</span>}
      </div>
      <p className="vbeinstr">{instructions(k, p).split("**").map((t, i) => (i % 2 ? <b key={i}>{t}</b> : t))}</p>
      <div className="vbegrid">
        <div className="vbetext">
          <h4>{p.title}</h4>
          {p.kind === "headings" && p.paras.map((t, i) => (
            <div key={i} className="vbepara">
              {sel(i, p.list.map((t, j) => `${LETTERS[j]} · ${t}`))}
              <p>{t}</p>
            </div>
          ))}
          {p.kind === "gaps" && p.paras.map((b, i) => <p key={i}>{bits(b, () => p.list.map((t, j) => `${LETTERS[j]} · ${t}`))}</p>)}
          {(p.kind === "mcq" || p.kind === "summary") && p.paras.map((t, i) => <p key={i}>{t}</p>)}
        </div>
        <div className="vbetask">
          {(p.kind === "headings" || p.kind === "gaps") && list(p.list)}
          {p.kind === "mcq" && (
            <ol className="vbeqs">
              {p.qs.map((q, i) => (
                <li key={i} className={i === 0 ? "ex" : ""}>
                  <b className="vbeq"><span>({i === 0 ? 0 : no(i)})</span> {q.q}</b>
                  <div className="vbeopts" role="radiogroup" aria-label={i === 0 ? "Example 0" : `Question ${no(i)}`}>
                    {q.opts.map((o, j) => {
                      const on = i === 0 ? j === p.key[0] : picks[i - 1] === j;
                      const mark = checked && i > 0 ? (j === p.key[i] ? " right" : on ? " wrong" : "") : "";
                      return (
                        <button key={j} type="button" role="radio" aria-checked={on} disabled={i === 0 || checked} className={"vbeopt" + (on ? " on" : "") + mark} onClick={() => onPick(i - 1, on ? null : j)}>
                          <b>{LETTERS[j]}</b><span>{o}</span>
                        </button>
                      );
                    })}
                  </div>
                </li>
              ))}
            </ol>
          )}
          {p.kind === "summary" && (
            <div className="vbesum">
              <h4>Summary</h4>
              <p>{bits(p.summary, (g) => p.opts[g])}</p>
            </div>
          )}
        </div>
      </div>
      {checked && (
        <ol className="vbekey">
          {[1, 2, 3, 4, 5].map((i) => {
            const ok = picks[i - 1] === p.key[i];
            return (
              <li key={i} className={ok ? "right" : "wrong"}>
                <b>{no(i)}</b>
                <span>
                  {ok ? <>Right: <b>{answerLabel(p, i, p.key[i])}</b></> : <>{picks[i - 1] === null ? "No answer" : <>You chose <s>{answerLabel(p, i, picks[i - 1]!)}</s></>} · Right: <b>{answerLabel(p, i, p.key[i])}</b></>}
                  {p.why[i] && <span className="note"> {p.why[i]}</span>}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

// ---------- Writing ----------

function CheckView({ c }: { c: EssayCheck }) {
  const [more, setMore] = useState(false);
  return (
    <div className="encheck">
      <div className="enscore"><b>{c.score}<small>/10</small></b><p>{c.summary}</p></div>
      {c.criteria.length > 0 && (
        <ul className="encrit">
          {c.criteria.map((x) => (
            <li key={x.name}>
              <div className="enrow"><b>{x.name}</b><span className="note" style={{ marginLeft: "auto" }}>{x.score}/{x.max}</span></div>
              <div className="enbar" aria-hidden="true"><i style={{ width: (x.score / x.max) * 100 + "%" }} /></div>
              <span className="note">{x.comment}</span>
            </li>
          ))}
        </ul>
      )}
      {c.good.length > 0 && <div><span className="eyebrow">Done well</span><ul className="engood">{c.good.map((g, i) => <li key={i}>{g}</li>)}</ul></div>}
      {c.fixes.length > 0 && (
        <div><span className="eyebrow">Fix these</span>
          <ul className="enfix">{c.fixes.map((f, i) => <li key={i}>{f.quote && <s>{f.quote}</s>} <b>{f.better}</b><span className="note">{f.problem}</span></li>)}</ul>
        </div>
      )}
      {c.vocab.length > 0 && (
        <div><span className="eyebrow">Better words</span>
          <ul className="envocab">{c.vocab.map((v, i) => <li key={i}><span>{v.plain}</span><span aria-hidden="true">→</span><b>{v.better}</b><span className="note">{v.why}</span></li>)}</ul>
        </div>
      )}
      {c.tips.length > 0 && <div><span className="eyebrow">Tips for the next draft</span><ul className="engood">{c.tips.map((g, i) => <li key={i}>{g}</li>)}</ul></div>}
      {c.improved && (more ? <div className="enbetter"><span className="eyebrow">The same paragraph, stronger</span><p>{c.improved}</p><button className="linkbtn" type="button" onClick={() => setMore(false)}>Hide</button></div>
        : <button className="linkbtn" type="button" style={{ alignSelf: "flex-start" }} onClick={() => setMore(true)}>Show a stronger version of this paragraph</button>)}
    </div>
  );
}

function Writing({ claudeOk, onTimer }: { claudeOk: boolean; onTimer: (l: string) => void }) {
  const [d, setD] = useState<EngDraft>(() => ({ ...EMPTY_DRAFT, ...lsGet<Partial<EngDraft>>(ENG_KEYS.draft, {}) }));
  const [pics, setPics] = useState<Partial<Record<EssayPart, Photo>>>({});
  const [busy, setBusy] = useState<Partial<Record<EssayPart | "all" | "plan", boolean>>>({});
  const [errs, setErrs] = useState<Partial<Record<EssayPart | "all" | "plan", string>>>({});
  const [planOpen, setPlanOpen] = useState(true);
  const [clearArmed, armClear] = useArmed();
  const ctls = useRef<AbortController[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const picFor = useRef<EssayPart>("intro");
  useEffect(() => { lsSet(ENG_KEYS.draft, d); }, [d]);
  useEffect(() => () => ctls.current.forEach((c) => c.abort()), []);
  const change = (p: Partial<EngDraft>) => setD((x) => ({ ...x, ...p }));
  const setPart = (k: EssayPart, t: string) => setD((x) => ({ ...x, parts: { ...x.parts, [k]: t } }));
  const written = ESSAY_PARTS.filter((p) => d.parts[p.key].trim() || pics[p.key]).length;
  const total = ESSAY_PARTS.reduce((n, p) => n + words(d.parts[p.key]), 0);
  const ctl = () => { const c = new AbortController(); ctls.current.push(c); return c; };

  async function plan() {
    if (busy.plan || !d.task.trim()) return;
    if (!claudeOk) return setErrs({ plan: claudeErr("no_key") });
    setBusy((b) => ({ ...b, plan: true })); setErrs((e) => ({ ...e, plan: "" })); setPlanOpen(true);
    onTimer("Writing: " + d.task.slice(0, 80));
    let latest = "";
    const p = painter(() => change({ plan: latest }));
    const r = await readStream({ prompt: essayPlanPrompt(d.task, ""), effort: "medium" }, ctl().signal, (t) => { latest = t; p.schedule(); });
    p.stop();
    if (r.text) change({ plan: r.text });
    if (r.err) setErrs((e) => ({ ...e, plan: r.err }));
    setBusy((b) => ({ ...b, plan: false }));
  }

  async function check(k: EssayPart | "all") {
    if (busy[k]) return;
    if (!claudeOk) return setErrs((e) => ({ ...e, [k]: claudeErr("no_key") }));
    const pic = k === "all" ? undefined : pics[k];
    setBusy((b) => ({ ...b, [k]: true })); setErrs((e) => ({ ...e, [k]: "" }));
    onTimer("Writing: " + (d.task.slice(0, 80) || "essay"));
    try {
      const data = await postJsonAnswer({ kind: "essaycheck", prompt: essayCheckPrompt(d.task, k, d.parts, !!pic), images: pic ? media([pic]) : [] }, ctl().signal);
      const c = cleanCheck(data);
      if (!c) throw new Error("Opti couldn't read Claude's check. Try again.");
      setD((x) => ({ ...x, checks: { ...x.checks, [k]: c }, ...(k !== "all" && c.read && !x.parts[k].trim() ? { parts: { ...x.parts, [k]: c.read } } : {}) }));
      if (k !== "all" && pic && c.read) setPics((p) => ({ ...p, [k]: undefined }));
    } catch (e) {
      if ((e as Error).name !== "AbortError") setErrs((x) => ({ ...x, [k]: (e as Error).message }));
    } finally {
      setBusy((b) => ({ ...b, [k]: false }));
    }
  }

  async function addPic(f: File | undefined) {
    if (!f) return;
    const k = picFor.current;
    try { const p = await readPhoto(f); setPics((x) => ({ ...x, [k]: p })); } catch (e) { setErrs((x) => ({ ...x, [k]: photoError(e) })); }
  }

  return (
    <div className="enpane">
      <div className="engrid wide">
        <div className="encol">
          <div>
            <label className="lbl" htmlFor="enTask">Your writing task</label>
            <textarea className="field area" id="enTask" rows={3} style={{ minHeight: 84 }} placeholder={'e.g. "Advantages and disadvantages of social media. Write a for and against essay."'} value={d.task} onChange={(e) => change({ task: e.target.value })} />
          </div>
          <div className="enrow">
            <button className="btn" type="button" disabled={!!busy.plan || !d.task.trim()} onClick={plan}>{d.plan ? "Build new arguments" : "Help me build arguments"}</button>
            {(d.task || d.plan || written > 0) && <button className="linkbtn danger" type="button" onClick={() => (clearArmed ? (setD(EMPTY_DRAFT), setPics({})) : armClear())}>{clearArmed ? "Tap again to clear everything" : "Start a new essay"}</button>}
          </div>
          {busy.plan && <Busy text="Building your arguments and a paragraph plan…" />}
          {errs.plan && <div className="msg bad" role="alert">{errs.plan}</div>}
          {d.plan && (
            <details className="enplan" open={planOpen} onToggle={(e) => setPlanOpen((e.target as HTMLDetailsElement).open)}>
              <summary>Arguments and plan</summary>
              <Prose text={d.plan} />
            </details>
          )}
          {!d.plan && !busy.plan && <p className="note enintro">Write the task, and Opti gives you arguments with examples, a plan for each paragraph, linking phrases and topic words. Then write the essay yourself on the right, one part at a time, and check each part.</p>}
        </div>
        <div className="encol">
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { addPic(e.target.files?.[0]); e.target.value = ""; }} />
          {ESSAY_PARTS.map((p) => {
            const c = d.checks[p.key];
            const pic = pics[p.key];
            return (
              <section key={p.key} className="enpart">
                <div className="enhead">
                  <label className="lbl" htmlFor={"en-" + p.key}>{p.name}</label>
                  <span className="note">{words(d.parts[p.key])} words</span>
                </div>
                <p className="note">{p.hint}</p>
                <textarea className="field area" id={"en-" + p.key} rows={4} placeholder={pic ? "Opti reads your photo when you check it." : "Write or paste this part, or add a photo of your handwriting."} value={d.parts[p.key]} onChange={(e) => setPart(p.key, e.target.value)} />
                {pic && (
                  <ul className="thumbs" aria-label={`Photo of the ${p.name.toLowerCase()}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <li><img src={pic.preview} alt={`Photo of the ${p.name.toLowerCase()}`} /><button type="button" aria-label="Remove photo" onClick={() => setPics((x) => ({ ...x, [p.key]: undefined }))}>×</button></li>
                  </ul>
                )}
                <div className="enrow">
                  <button className="btn sm" type="button" disabled={!!busy[p.key] || (!d.parts[p.key].trim() && !pic)} onClick={() => check(p.key)}>{c ? "Check again" : "Check this part"}</button>
                  {!pic && <button className="btn ghost sm" type="button" onClick={() => { picFor.current = p.key; fileRef.current?.click(); }}>Add photo</button>}
                </div>
                {busy[p.key] && <Busy text={`Checking your ${p.name.toLowerCase()}…`} />}
                {errs[p.key] && <div className="msg bad" role="alert">{errs[p.key]}</div>}
                {c && !busy[p.key] && <CheckView c={c} />}
              </section>
            );
          })}
          <section className="enpart all">
            <div className="enhead"><b>The whole essay</b><span className="note">{total} words · {written} of 4 parts</span></div>
            <p className="note">When all four parts are written, get a mark for the whole essay: task and content, organisation, vocabulary and grammar.</p>
            <div className="enrow"><button className="btn" type="button" disabled={!!busy.all || written < 4} onClick={() => check("all")}>{d.checks.all ? "Check the whole essay again" : "Check the whole essay"}</button></div>
            {busy.all && <Busy text="Reading your whole essay…" />}
            {errs.all && <div className="msg bad" role="alert">{errs.all}</div>}
            {d.checks.all && !busy.all && <CheckView c={d.checks.all} />}
          </section>
        </div>
      </div>
      {d.task.trim() && (
        <TutorChat
          subject="English writing"
          lang="en"
          chatKey={d.task}
          exercise={"Writing task: " + d.task}
          solution={[d.plan, ...ESSAY_PARTS.map((p) => d.parts[p.key].trim() && `[The student's ${p.name.toLowerCase()}]\n${d.parts[p.key]}`)].filter(Boolean).join("\n\n")}
          ready
          asks={["Give me one more argument", "Is my argument strong enough?", "Help me write a topic sentence", "Give me an example I can use"]}
        />
      )}
    </div>
  );
}

// ---------- Exercises ----------

function Exercises({ photos: given, homework, onExercises }: { photos: Photo[]; homework: string; onExercises: EngSolveProps["onExercises"] }) {
  const [text, setText] = useState("");
  const [photos, setPhotos] = useState<Photo[]>(given);
  const [note, setNote] = useState("");
  const own = !!text.trim() || photos.length > 0;
  return (
    <div className="enpane">
      <div className="encol narrow">
        <p className="note enintro">Upload any English exercise: a grammar or vocabulary task, reading questions or a writing task. Opti works out what kind it is, explains the rules it needs, gives you easier practice and then solves every item with a reason.</p>
        <MaterialBox id="enEx" label="Your exercise" placeholder="Paste the exercise here, or add a photo of the page…" text={text} setText={setText} photos={photos} setPhotos={setPhotos} rows={8} />
        <div>
          <label className="lbl" htmlFor="enExNote">Anything to add? <span className="segsub">(optional, e.g. &quot;only exercise 3&quot;)</span></label>
          <input className="field" id="enExNote" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <div className="enrow">
          <button className="btn" type="button" disabled={!own && !homework} onClick={() => onExercises(own ? { text, photos } : null, note.trim())}>Solve</button>
          <span className="note">{own ? "Solves what you added here." : homework ? `Nothing added: Opti solves ${homework} from Notion.` : "Add the exercise first."}</span>
        </div>
      </div>
    </div>
  );
}

// ---------- the window ----------

export default function EngSolve(p: EngSolveProps) {
  const [skill, setSkillState] = useState<EngSkill>(p.start);
  const [toVocab, setToVocab] = useState<{ text: string; go: number } | null>(null);
  // Each skill stays mounted once opened, so switching tabs keeps what is on it.
  const [seen, setSeen] = useState<Set<EngSkill>>(() => new Set([p.start]));
  const setSkill = (k: EngSkill) => { setSkillState(k); setSeen((s) => (s.has(k) ? s : new Set(s).add(k))); lsSet(ENG_KEYS.skill, k); };
  const { onClose } = p;
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector(".tutor")) onClose(); };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [onClose]);

  return (
    <div className="overlay wsover" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sheet ws ensolve" role="dialog" aria-modal="true" aria-labelledby="enTitle">
        <div className="wshead">
          <div className="wstitle">
            <h1 id="enTitle">ENG · Solve</h1>
            <p className="note">{ENG_SKILLS.find((s) => s.key === skill)!.desc}</p>
          </div>
          <div className="actions"><button type="button" className="x wsclose" aria-label="Close" onClick={onClose}>×</button></div>
        </div>
        <div className="smtabs entabs" role="tablist" aria-label="English skills">
          {ENG_SKILLS.map((s) => (
            <button key={s.key} type="button" role="tab" aria-selected={skill === s.key} className={"smtab" + (skill === s.key ? " on" : "")} onClick={() => setSkill(s.key)}>
              <span className="lab">{s.name}</span>
            </button>
          ))}
        </div>
        <div className="enbody">
          {seen.has("vocab") && <div hidden={skill !== "vocab"}><Vocab key={toVocab?.go || 0} start={toVocab} photos={p.photos} claudeOk={p.claudeOk} onTimer={p.onTimer} onStudy={p.onStudy} /></div>}
          {seen.has("reading") && <div hidden={skill !== "reading"}><Reading claudeOk={p.claudeOk} onTimer={p.onTimer} onWords={(text) => { setToVocab({ text, go: Date.now() }); setSkill("vocab"); }} /></div>}
          {seen.has("writing") && <div hidden={skill !== "writing"}><Writing claudeOk={p.claudeOk} onTimer={p.onTimer} /></div>}
          {seen.has("exercises") && <div hidden={skill !== "exercises"}><Exercises photos={p.photos} homework={p.homework} onExercises={p.onExercises} /></div>}
        </div>
      </div>
    </div>
  );
}
