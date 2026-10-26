"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getJson, postJson, UiError } from "@/lib/client";
import { photoError, readPhoto } from "@/lib/photos";
import { NEW_PROGRESS, PASS, STEPS, STEP_HIDE, checkTyped, isHidden, isLearned, joinPoem, nextReview, nextStanza, splitPoem, todayLine, tokens, type Check, type Hide, type Poem, type PoemFields, type StanzaHelp } from "@/lib/poems";
import { poemHelpPrompt, poemReadPrompt } from "@/lib/prompts";
import { KEYS, lsGet, lsSet, newId } from "@/lib/storage";
import { findSubject, type Subject } from "@/lib/subjects";
import { dayKey } from "@/lib/time";
import type { EventRow, Photo } from "@/lib/types";
import { useArmed } from "./useArmed";

// Poems by heart (eilėraščiai), on the Revise tab. A poem goes in from a photo or pasted text;
// Claude reads it off the photo and writes a hint per stanza. Each stanza is learned in five
// steps that hide more and more of it, ending with saying it from memory. Learned stanzas are
// joined up, and the whole poem comes back for review until the day it is recited.

type View =
  | { k: "list" }
  | { k: "poem"; id: string }
  | { k: "learn"; id: string; s: number; step: number }
  | { k: "recite"; id: string; which: number[]; hide: Hide; why: "join" | "review" };

interface Props {
  subjects: Subject[]; // School subjects
  notionOk: boolean;
  claudeOk: boolean;
  onEvents: (f: (cur: EventRow[]) => EventRow[]) => void;
  start?: string | null; // a poem just added from a subject's Poem button: opened, and its hints written
}

const isLocal = (id: string) => id.startsWith("l");
const langOf = (s?: Subject) => (s && (s.lang === "en" || s.kind === "eng") ? "en" : "lt");

export interface PoemInput { id: string | null; subject: string; title: string; author: string; text: string; by: string | null; toCal: boolean }

// Saves a new poem (to Notion, or this browser without it) and keeps it in the cache, so the
// Poems view finds it when it opens. Also puts the reciting day on the Calendar if asked.
export async function addPoem(x: PoemInput, o: { notionOk: boolean; subjects: Subject[]; onEvents: Props["onEvents"]; onErr: (e: string) => void }): Promise<Poem> {
  const stanzas = splitPoem(x.text);
  const fields = { subject: x.subject, title: x.title, author: x.author, stanzas, by: x.by, about: "", help: [], prog: { ...NEW_PROGRESS } };
  let poem: Poem = { ...fields, id: newId(), url: "", created: Date.now() };
  if (o.notionOk) poem = (await postJson("/api/poems", fields)).poem as Poem;
  lsSet(KEYS.poems, [poem, ...lsGet<Poem[]>(KEYS.poems, []).filter((p) => p.id !== poem.id)]);
  if (x.toCal && x.by && o.notionOk) {
    const s = findSubject(o.subjects, x.subject);
    const name = (langOf(s) === "lt" ? "Eilėraštis: " : "Poem: ") + (x.title || stanzas[0][0]);
    postJson("/api/events", { name, kind: "Deadline", date: x.by, subject: x.subject })
      .then((j) => o.onEvents((cur) => cur.concat(j.event as EventRow)))
      .catch((e) => o.onErr("The poem is saved, but it didn't go on the Calendar: " + (e as Error).message));
  }
  return poem;
}

export default function Poems({ subjects, notionOk, claudeOk, onEvents, start }: Props) {
  const [poems, setPoemsState] = useState<Poem[]>(() => lsGet<Poem[]>(KEYS.poems, []));
  const [err, setErr] = useState("");
  const [view, setView] = useState<View>(() => (start ? { k: "poem", id: start } : { k: "list" }));
  const [adding, setAdding] = useState<Poem | null | "new">(null);
  const [hinting, setHinting] = useState<string[]>([]); // poems Claude is writing hints for
  const [today] = useState(() => dayKey(Date.now()));
  const ref = useRef(poems);
  const chain = useRef<Promise<unknown>>(Promise.resolve());

  const commit = useCallback((next: Poem[]) => { ref.current = next; setPoemsState(next); lsSet(KEYS.poems, next); }, []);

  useEffect(() => {
    if (!notionOk) return void Promise.resolve().then(() => setErr(""));
    let live = true; // a late answer from before Opti knew Notion is missing is dropped
    getJson("/api/poems")
      .then((j) => {
        if (!live) return;
        const server = j.poems as Poem[];
        // Poems saved a moment ago may not be listed yet; poems kept only here stay.
        const keep = ref.current.filter((x) => (isLocal(x.id) || Date.now() - x.created < 120000) && !server.some((s) => s.id === x.id));
        commit(server.concat(keep).sort((a, b) => b.created - a.created));
        setErr("");
      })
      .catch((e) => { if (live) setErr((e as Error).message); });
    return () => { live = false; };
  }, [notionOk, commit]);

  // Changes show at once and go to Notion one after another, so they arrive in order.
  const change = useCallback((id: string, f: PoemFields) => {
    const cur = ref.current.find((x) => x.id === id);
    if (!cur) return;
    commit(ref.current.map((x) => (x.id === id ? { ...x, ...f } : x)));
    if (isLocal(id) || !notionOk) return;
    const count = (f.stanzas || cur.stanzas).length;
    chain.current = chain.current
      .then(() => postJson("/api/poems/" + id, { ...f, count }, "PATCH"))
      .then(() => setErr(""))
      .catch((e) => setErr((e as Error).message));
  }, [commit, notionOk]);

  // Claude's hints, written after the poem is saved so a slow answer never holds it up.
  const writeHints = useCallback(async (p: Poem) => {
    if (!claudeOk) return;
    setHinting((h) => h.concat(p.id));
    try {
      const s = findSubject(subjects, p.subject);
      const j = await postJson("/api/claude/json", { kind: "poemhelp", prompt: poemHelpPrompt(p.stanzas, p.title, p.author, langOf(s)) });
      const d = j.data as { title: string; author: string; about: string; help: StanzaHelp[] };
      const help = p.stanzas.map((_, i) => d.help[i] || { gist: "", picture: "" });
      const cur = ref.current.find((x) => x.id === p.id);
      if (cur) change(p.id, { about: d.about, help, ...(!cur.title && d.title ? { title: d.title } : {}), ...(!cur.author && d.author ? { author: d.author } : {}) });
    } catch (e) {
      setErr("Couldn't write the memory hints: " + (e as Error).message);
    } finally {
      setHinting((h) => h.filter((x) => x !== p.id));
    }
  }, [claudeOk, subjects, change]);

  // A poem added from a subject gets its hints here, where they are saved.
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !start) return;
    started.current = true;
    const p = ref.current.find((x) => x.id === start);
    if (p && !p.help.length) writeHints(p);
  }, [start, writeHints]);

  async function save(x: PoemInput) {
    const old = x.id ? ref.current.find((p) => p.id === x.id) : null;
    if (old) {
      const stanzas = splitPoem(x.text);
      const same = joinPoem(old.stanzas) === joinPoem(stanzas);
      change(old.id, { subject: x.subject, title: x.title, author: x.author, by: x.by, ...(same ? {} : { stanzas, help: [], prog: { ...NEW_PROGRESS } }) });
      if (!same) writeHints({ ...old, stanzas, title: x.title, author: x.author });
      return;
    }
    const poem = await addPoem(x, { notionOk, subjects, onEvents, onErr: setErr });
    commit([poem, ...ref.current.filter((p) => p.id !== poem.id)]);
    writeHints(poem);
    setView({ k: "poem", id: poem.id });
  }

  function remove(id: string) {
    commit(ref.current.filter((x) => x.id !== id));
    setView({ k: "list" });
    if (!isLocal(id) && notionOk) chain.current = chain.current.then(() => postJson("/api/poems/" + id, {}, "DELETE")).catch((e) => setErr((e as Error).message));
  }

  const poem = view.k !== "list" ? poems.find((x) => x.id === view.id) : null;
  const sheet = adding && <AddPoem poem={adding === "new" ? null : adding} subjects={subjects} notionOk={notionOk} claudeOk={claudeOk} onSave={save} onClose={() => setAdding(null)} />;

  if (view.k === "list" || !poem) {
    return (
      <section className="card poems" aria-label="Poems by heart">
        <div className="outhead">
          <div>
            <h1>Poems by heart</h1>
            <p className="note">Add an eilėraštis from a photo or text. Learn it a stanza at a time, then say it whole until the day you recite it.</p>
          </div>
          <button className="btn" type="button" onClick={() => setAdding("new")}>Add a poem</button>
        </div>
        {err && <div className="msg bad" role="alert">{err}</div>}
        {!notionOk && <div className="msg warn">Notion isn&apos;t connected, so poems stay in this browser only.</div>}
        {poems.length ? (
          <ul className="dlist">
            {poems.map((p) => {
              const t = todayLine(p, today);
              const s = findSubject(subjects, p.subject);
              return (
                <li key={p.id} className={t.urgent ? "top" : ""}>
                  <span className="swatch" style={{ background: s?.color || "var(--muted)" }} />
                  <span className="txt">
                    <b>{p.title || p.stanzas[0][0]}{p.author ? <span className="pauthor"> · {p.author}</span> : null}</b>
                    <Meter p={p} />
                    <small className={t.urgent ? "soon" : ""}>{t.text}{p.by ? ` Reciting ${p.by === today ? "today" : "on " + p.by}.` : ""}</small>
                  </span>
                  <button className="btn ghost sm" type="button" onClick={() => setView({ k: "poem", id: p.id })}>Open</button>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="pempty">
            <p className="note">No poems yet. Snap the textbook page, or paste the poem, and Opti splits it into stanzas.</p>
          </div>
        )}
        {sheet}
      </section>
    );
  }

  const back = () => setView({ k: "poem", id: poem.id });
  const lang = langOf(findSubject(subjects, poem.subject));

  if (view.k === "learn")
    return (
      <Learn
        key={view.s}
        poem={poem}
        s={view.s}
        step={view.step}
        busyHints={hinting.includes(poem.id)}
        onStep={(step) => setView({ ...view, step })}
        onBack={back}
        onPassed={() => {
          const learned = [...new Set([...poem.prog.learned, view.s])].sort((a, b) => a - b);
          const weak = poem.prog.weak.filter((i) => i !== view.s);
          const all = learned.length >= poem.stanzas.length;
          change(poem.id, { prog: { ...poem.prog, learned, weak, last: today, due: all && !poem.prog.due ? nextReview(poem.prog, true, today, poem.by).due : poem.prog.due } });
        }}
        onJoin={() => setView({ k: "recite", id: poem.id, which: poem.stanzas.map((_, i) => i).filter((i) => i <= view.s), hide: "letters", why: "join" })}
        onNext={(n) => setView({ k: "learn", id: poem.id, s: n, step: 0 })}
      />
    );

  if (view.k === "recite")
    return (
      <Recite
        poem={poem}
        which={view.which}
        hide={view.hide}
        why={view.why}
        onBack={back}
        onDone={(missed) => {
          const weak = [...new Set(missed)].sort((a, b) => a - b);
          if (view.why === "review" && isLearned(poem)) change(poem.id, { prog: { ...nextReview(poem.prog, missed.length === 0, today, poem.by), weak } });
          else change(poem.id, { prog: { ...poem.prog, weak: [...new Set([...poem.prog.weak.filter((i) => !view.which.includes(i)), ...weak])].sort((a, b) => a - b), last: today } });
        }}
        onPractise={(i) => setView({ k: "learn", id: poem.id, s: i, step: 2 })}
      />
    );

  return (
    <PoemPage
      poem={poem}
      today={today}
      lang={lang}
      color={findSubject(subjects, poem.subject)?.color}
      busyHints={hinting.includes(poem.id)}
      err={err}
      onList={() => setView({ k: "list" })}
      onEdit={() => setAdding(poem)}
      onDelete={() => remove(poem.id)}
      onHints={() => writeHints(poem)}
      claudeOk={claudeOk}
      onLearn={(s) => setView({ k: "learn", id: poem.id, s, step: poem.prog.learned.includes(s) ? 2 : 0 })}
      onRecite={(which, hide, why) => setView({ k: "recite", id: poem.id, which, hide, why })}
      sheet={sheet}
    />
  );
}

// How many stanzas are learned, as a bar.
function Meter({ p }: { p: Poem }) {
  const n = p.prog.learned.length;
  return (
    <span className="pmeter" role="img" aria-label={`${n} of ${p.stanzas.length} stanzas learned`}>
      {p.stanzas.map((_, i) => <i key={i} className={p.prog.weak.includes(i) ? "weak" : p.prog.learned.includes(i) ? "on" : ""} />)}
    </span>
  );
}

// ---------- the poem ----------

function PoemPage(p: {
  poem: Poem; today: string; lang: "lt" | "en"; color?: string; busyHints: boolean; err: string; claudeOk: boolean; sheet: React.ReactNode;
  onList: () => void; onEdit: () => void; onDelete: () => void; onHints: () => void;
  onLearn: (s: number) => void; onRecite: (which: number[], hide: Hide, why: "join" | "review") => void;
}) {
  const { poem } = p;
  const [delArmed, armDel] = useArmed();
  const next = nextStanza(poem);
  const learned = poem.prog.learned;
  const all = poem.stanzas.map((_, i) => i);
  const t = todayLine(poem, p.today);
  const due = isLearned(poem) && poem.prog.due && poem.prog.due <= p.today;

  // The one thing to do next, as the big button.
  let main: { label: string; go: () => void } | null = null;
  if (poem.prog.weak.length) main = { label: `Practise stanza ${poem.prog.weak[0] + 1}`, go: () => p.onLearn(poem.prog.weak[0]) };
  else if (next >= 0) main = { label: `Learn stanza ${next + 1}`, go: () => p.onLearn(next) };
  else main = { label: due ? "Review: say the whole poem" : "Say the whole poem", go: () => p.onRecite(all, "none", "review") };

  return (
    <section className="card poems" aria-label={poem.title || "Poem"}>
      <div className="outhead">
        <button className="linkbtn" type="button" onClick={p.onList}>‹ All poems</button>
        <div className="actions">
          <button className="btn ghost sm" type="button" onClick={p.onEdit}>Edit</button>
          <button className="btn ghost sm" type="button" onClick={() => (delArmed ? p.onDelete() : armDel())}>{delArmed ? "Tap again to delete" : "Delete"}</button>
        </div>
      </div>
      <div>
        <h1 style={{ "--subj": p.color } as React.CSSProperties}>{poem.title || poem.stanzas[0][0]}</h1>
        <p className="note">{[poem.author, `${poem.stanzas.length} ${poem.stanzas.length === 1 ? "stanza" : "stanzas"}`, poem.by ? `reciting ${poem.by === p.today ? "today" : "on " + poem.by}` : ""].filter(Boolean).join(" · ")}</p>
      </div>
      {p.err && <div className="msg bad" role="alert">{p.err}</div>}

      <div className="pnext">
        <Meter p={poem} />
        <p className={"note" + (t.urgent ? " soon" : "")}>{t.text}</p>
        <div className="actions">
          {main && <button className="btn" type="button" onClick={main.go}>{main.label}</button>}
          {learned.length > 1 && next >= 0 && <button className="btn ghost" type="button" onClick={() => p.onRecite(learned, "letters", "join")}>Say what you know ({learned.length})</button>}
          {isLearned(poem) && !main.label.startsWith("Review") && !main.label.startsWith("Say the whole") && <button className="btn ghost" type="button" onClick={() => p.onRecite(all, "none", "review")}>Say the whole poem</button>}
          {isLearned(poem) && <button className="btn ghost" type="button" onClick={() => p.onRecite(all, "letters", "join")}>With first letters</button>}
        </div>
      </div>

      {(poem.about || p.busyHints) && (
        <div className="pabout">
          <h2>{p.lang === "lt" ? "Apie ką šis eilėraštis" : "What it's about"}</h2>
          <p>{poem.about || "Claude is reading the poem…"}</p>
        </div>
      )}
      {!poem.about && !p.busyHints && p.claudeOk && <button className="linkbtn" type="button" style={{ alignSelf: "flex-start" }} onClick={p.onHints}>Ask Claude for memory hints</button>}

      <ol className="pstanzas">
        {poem.stanzas.map((lines, i) => {
          const st = poem.prog.weak.includes(i) ? "weak" : learned.includes(i) ? "on" : i === next ? "next" : "";
          return (
            <li key={i} className={"pst " + st}>
              <div className="psthead">
                <b>Stanza {i + 1}</b>
                <span className={"pchip " + st}>{st === "weak" ? "Practise again" : st === "on" ? "Learned" : st === "next" ? "Next" : "Not yet"}</span>
                <button className="btn ghost sm" type="button" onClick={() => p.onLearn(i)}>{learned.includes(i) ? "Practise" : "Learn"}</button>
              </div>
              <div className="ptext">{lines.map((l, j) => <span key={j}>{l}</span>)}</div>
              {poem.help[i]?.gist && <p className="note">{poem.help[i].gist}</p>}
            </li>
          );
        })}
      </ol>
      {p.sheet}
    </section>
  );
}

// ---------- a stanza with words hidden ----------

function Masked({ lines, hide, open, onOpen, marks }: { lines: string[]; hide: Hide; open?: Set<string>; onOpen?: (k: string) => void; marks?: Check["marks"] }) {
  return (
    <div className="ptext big">
      {lines.map((l, li) => {
        let wi = 0;
        return (
          <span key={li}>
            {tokens(l).map((t, i) => {
              const k = li + ":" + i;
              const mark = t.word && marks ? marks[li]?.[wi++] : undefined;
              const hidden = isHidden(hide, li, i, t.word) && !open?.has(k);
              return (
                <span key={i} className="pw">
                  {t.pre}
                  {hidden ? (
                    <button type="button" className="pgap" style={{ "--n": t.word.length } as React.CSSProperties} aria-label="Show this word" onClick={() => onOpen?.(k)}>
                      {hide === "letters" ? t.word[0] : ""}
                    </button>
                  ) : (
                    <span className={mark ? "pm " + mark : undefined}>{t.word}</span>
                  )}
                  {t.post}{" "}
                </span>
              );
            })}
          </span>
        );
      })}
    </div>
  );
}

// Typing it, or saying it and marking yourself. pass: a word-perfect or near stanza.
function SayCheck({ lines, onResult }: { lines: string[]; onResult: (pass: boolean, missedSome: boolean) => void }) {
  const [typed, setTyped] = useState("");
  const [res, setRes] = useState<Check | null>(null);
  const [shown, setShown] = useState(false);
  if (res)
    return (
      <div className="pcheck">
        <div className={"msg " + (res.score >= PASS ? "ok" : "warn")} role="status">
          {res.score >= PASS ? `${res.score}% right. ${res.score === 100 ? "Word-perfect!" : "Almost word-perfect."}` : `${res.score}% right. The red words were missing; go over them and try again.`}
          {res.extra > 0 ? ` ${res.extra} extra ${res.extra === 1 ? "word" : "words"} typed.` : ""}
        </div>
        <Masked lines={lines} hide="all" marks={res.marks} />
        <p className="note"><span className="pm close">Underlined</span> words are right but miss a mark like ė or š.</p>
        <div className="actions">
          {res.score >= PASS ? <button className="btn" type="button" onClick={() => onResult(true, false)}>Continue</button> : <button className="btn" type="button" onClick={() => onResult(false, true)}>Go over it again</button>}
          <button className="btn ghost" type="button" onClick={() => { setRes(null); setTyped(""); }}>Type it again</button>
        </div>
      </div>
    );
  if (shown)
    return (
      <div className="pcheck">
        <Masked lines={lines} hide="all" />
        <p className="note">How did it go?</p>
        <div className="actions">
          <button className="btn" type="button" onClick={() => onResult(true, false)}>Word-perfect</button>
          <button className="btn ghost" type="button" onClick={() => onResult(false, true)}>A few slips</button>
          <button className="btn ghost" type="button" onClick={() => onResult(false, false)}>Forgot parts</button>
        </div>
      </div>
    );
  return (
    <div className="pcheck">
      <textarea className="field area" rows={Math.max(4, lines.length + 1)} aria-label="Type the stanza from memory" placeholder="Type it from memory… (or say it out loud and press Show me)" value={typed} onChange={(e) => setTyped(e.target.value)} />
      <div className="actions">
        <button className="btn" type="button" disabled={!typed.trim()} onClick={() => setRes(checkTyped(lines, typed))}>Check</button>
        <button className="btn ghost" type="button" onClick={() => setShown(true)}>I said it, show me</button>
      </div>
    </div>
  );
}

// ---------- learning one stanza ----------

function Learn(p: { poem: Poem; s: number; step: number; busyHints: boolean; onStep: (n: number) => void; onBack: () => void; onPassed: () => void; onJoin: () => void; onNext: (n: number) => void }) {
  const { poem, s, step } = p;
  const lines = poem.stanzas[s];
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [done, setDone] = useState(false);
  const [hint, setHint] = useState(step === 0);
  const help = poem.help[s];
  const hide = STEP_HIDE[step];
  const go = (n: number) => { setOpen(new Set()); p.onStep(n); };
  const nextNew = poem.stanzas.findIndex((_, i) => i > s && !poem.prog.learned.includes(i));

  return (
    <section className="card poems" aria-label={`Learning stanza ${s + 1}`}>
      <div className="outhead">
        <button className="linkbtn" type="button" onClick={p.onBack}>‹ {poem.title || "Poem"}</button>
        <span className="note">Stanza {s + 1} of {poem.stanzas.length}</span>
      </div>

      <ol className="psteps" aria-label="Steps">
        {STEPS.map((x, i) => (
          <li key={x.key} className={i === step && !done ? "on" : i < step || done ? "done" : ""}>
            <button type="button" onClick={() => { setDone(false); go(i); }} aria-current={i === step && !done ? "step" : undefined}>{i + 1}<span>{x.name}</span></button>
          </li>
        ))}
      </ol>

      {done ? (
        <div className="pdone">
          <h2>Stanza {s + 1} learned</h2>
          <p className="note">{s > 0 ? "Now join it to the stanzas before it, so the poem flows in one go." : nextNew >= 0 ? "Take a short break, or go on to the next one." : "That's the whole poem. Say it all once to fix it in memory."}</p>
          <div className="actions">
            {s > 0 && <button className="btn" type="button" onClick={p.onJoin}>Say stanzas 1–{s + 1}</button>}
            {nextNew >= 0 && <button className={"btn" + (s > 0 ? " ghost" : "")} type="button" onClick={() => p.onNext(nextNew)}>Learn stanza {nextNew + 1}</button>}
            <button className="btn ghost" type="button" onClick={p.onBack}>Done for now</button>
          </div>
        </div>
      ) : (
        <>
          <p className="ptip">{STEPS[step].tip}</p>
          {hide === "none" ? (
            <SayCheck
              key={"c" + step}
              lines={lines}
              onResult={(pass, slips) => {
                if (pass) { p.onPassed(); setDone(true); }
                else go(slips ? 3 : 2);
              }}
            />
          ) : (
            <>
              <Masked lines={lines} hide={hide} open={open} onOpen={(k) => setOpen((o) => new Set(o).add(k))} />
              <div className="actions">
                {step > 0 && <button className="btn ghost" type="button" onClick={() => go(step - 1)}>Easier</button>}
                <button className="btn" type="button" onClick={() => go(step + 1)}>{step === 0 ? "I've read it 3 times" : "I said it, next step"}</button>
              </div>
            </>
          )}
          {hide !== "none" && (help?.picture || p.busyHints) && (
            <div className="phint">
              <button type="button" className="linkbtn" aria-expanded={hint} onClick={() => setHint(!hint)}>{hint ? "Hide the hint" : "Show the hint"}</button>
              {hint && (help ? <><p><b>{help.gist}</b></p><p>{help.picture}</p></> : <p className="note">Claude is writing the hint…</p>)}
            </div>
          )}
        </>
      )}
    </section>
  );
}

// ---------- saying several stanzas, or the whole poem ----------

function Recite(p: { poem: Poem; which: number[]; hide: Hide; why: "join" | "review"; onBack: () => void; onDone: (missed: number[]) => void; onPractise: (i: number) => void }) {
  const { poem, which } = p;
  const [at, setAt] = useState(0);
  const [hide, setHide] = useState<Hide>(p.hide);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [missed, setMissed] = useState<number[]>([]);
  const [finished, setFinished] = useState(false);
  const i = which[at];

  function mark(ok: boolean) {
    const m = ok ? missed : missed.concat(i);
    setMissed(m);
    setOpen(new Set());
    if (at + 1 < which.length) setAt(at + 1);
    else { setFinished(true); p.onDone(m); }
  }

  const title = which.length === poem.stanzas.length ? "The whole poem" : `Stanzas ${which[0] + 1}–${which[which.length - 1] + 1}`;
  if (finished)
    return (
      <section className="card poems" aria-label={title}>
        <button className="linkbtn" type="button" style={{ alignSelf: "flex-start" }} onClick={p.onBack}>‹ {poem.title || "Poem"}</button>
        <div className="pdone">
          <h2>{missed.length ? `${which.length - missed.length} of ${which.length} stanzas went well` : "Every stanza, well done"}</h2>
          <p className="note">
            {missed.length
              ? `Go over stanza ${missed.map((x) => x + 1).join(", ")} again; ${missed.length === 1 ? "it's" : "they're"} marked to practise.`
              : p.why === "review" && poem.prog.due ? `Next review on ${poem.prog.due}. Opti spaces them out so it sticks.` : "Keep going like this and it'll stick."}
          </p>
          <div className="actions">
            {missed.length > 0 && <button className="btn" type="button" onClick={() => p.onPractise(missed[0])}>Practise stanza {missed[0] + 1}</button>}
            <button className={"btn" + (missed.length ? " ghost" : "")} type="button" onClick={p.onBack}>Back to the poem</button>
          </div>
        </div>
      </section>
    );

  return (
    <section className="card poems" aria-label={title}>
      <div className="outhead">
        <button className="linkbtn" type="button" onClick={p.onBack}>‹ {poem.title || "Poem"}</button>
        <div className="seg" role="group" aria-label="Help">
          <button type="button" aria-pressed={hide === "letters"} onClick={() => setHide("letters")}>First letters</button>
          <button type="button" aria-pressed={hide === "none"} onClick={() => setHide("none")}>Nothing</button>
        </div>
      </div>
      <div>
        <h1>{title}</h1>
        <p className="note">Stanza {i + 1} · {at + 1} of {which.length}. Say it out loud{at > 0 ? ", running on from the last one" : ""}.</p>
      </div>
      {hide === "letters" ? (
        <>
          <Masked lines={poem.stanzas[i]} hide="letters" open={open} onOpen={(k) => setOpen((o) => new Set(o).add(k))} />
          <div className="actions">
            <button className="btn" type="button" onClick={() => mark(open.size === 0)}>Next stanza</button>
            <span className="note">{open.size ? `${open.size} ${open.size === 1 ? "word" : "words"} peeked, so it's marked to practise.` : "Tap a word only if you're stuck."}</span>
          </div>
        </>
      ) : (
        <SayCheck key={at} lines={poem.stanzas[i]} onResult={(pass) => mark(pass)} />
      )}
    </section>
  );
}

// ---------- adding or editing a poem ----------

export function AddPoem(p: { poem: Poem | null; subjects: Subject[]; subject?: string; notionOk: boolean; claudeOk: boolean; onSave: (x: PoemInput) => Promise<void>; onClose: () => void }) {
  const lt = p.subjects.find((s) => s.kind === "lt") || p.subjects[0];
  const [subject, setSubject] = useState(p.poem?.subject || p.subject || lt?.code || "LT");
  const [title, setTitle] = useState(p.poem?.title || "");
  const [author, setAuthor] = useState(p.poem?.author || "");
  const [text, setText] = useState(p.poem ? joinPoem(p.poem.stanzas) : "");
  const [by, setBy] = useState(p.poem?.by || "");
  const [toCal, setToCal] = useState(!p.poem);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [busy, setBusy] = useState<"" | "reading" | "saving">("");
  const [err, setErr] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const stanzas = splitPoem(text);
  const changedText = p.poem && joinPoem(p.poem.stanzas) !== joinPoem(stanzas);

  async function addPhotos(files: File[]) {
    setErr("");
    for (const f of files.slice(0, 6 - photos.length)) {
      try {
        const ph = await readPhoto(f);
        setPhotos((x) => x.concat(ph));
      } catch (e) {
        setErr(photoError(e));
      }
    }
  }

  async function read() {
    setBusy("reading");
    setErr("");
    try {
      const j = await postJson("/api/claude/json", { kind: "poem", prompt: poemReadPrompt(text), images: photos.map(({ data, mediaType }) => ({ data, mediaType })) });
      const d = j.data as { title: string; author: string; stanzas: string[][] };
      if (!d.stanzas.length) throw new UiError("Claude couldn't find a poem on the photo.");
      setText(joinPoem(d.stanzas));
      if (d.title && !title) setTitle(d.title);
      if (d.author && !author) setAuthor(d.author);
      setPhotos([]);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function save() {
    setBusy("saving");
    setErr("");
    try {
      await p.onSave({ id: p.poem?.id || null, subject, title: title.trim(), author: author.trim(), text, by: by || null, toCal: toCal && !!by });
      p.onClose();
    } catch (e) {
      setErr((e as Error).message);
      setBusy("");
    }
  }

  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget && !busy) p.onClose(); }}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={p.poem ? "Edit poem" : "Add a poem"}>
        <div className="outhead">
          <h2>{p.poem ? "Edit poem" : "Add a poem"}</h2>
          <button className="x" type="button" aria-label="Close" disabled={!!busy} onClick={p.onClose}>×</button>
        </div>

        <div className="pform">
          <label className="lbl">Title<input className="field" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Kalnai kelia" /></label>
          <label className="lbl">Poet<input className="field" value={author} onChange={(e) => setAuthor(e.target.value)} placeholder="e.g. Maironis" /></label>
          <label className="lbl">Subject
            <select className="field" value={subject} onChange={(e) => setSubject(e.target.value)}>
              {p.subjects.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
            </select>
          </label>
          <label className="lbl">Reciting on<input className="field" type="date" value={by} onChange={(e) => setBy(e.target.value)} /></label>
        </div>

        <div className="pphotos">
          <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { addPhotos(Array.from(e.target.files || [])); e.target.value = ""; }} />
          <button className="btn ghost sm" type="button" disabled={!!busy || photos.length >= 6 || !p.claudeOk} onClick={() => fileRef.current?.click()}>Add a photo</button>
          {photos.map((ph, i) => (
            <span key={i} className="pthumb">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={ph.preview} alt={`Photo ${i + 1}`} />
              <button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => setPhotos((x) => x.filter((_, j) => j !== i))}>×</button>
            </span>
          ))}
          {photos.length > 0 && <button className="btn sm" type="button" disabled={!!busy} onClick={read}>{busy === "reading" ? "Reading the poem…" : "Read the poem off the photo"}</button>}
          {!p.claudeOk && <span className="note">Photos need Claude.</span>}
        </div>

        <label className="lbl" htmlFor="poemText">The poem <span className="note" style={{ display: "inline" }}>(a blank line between stanzas)</span></label>
        <textarea
          id="poemText"
          className="field area"
          rows={12}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => {
            const imgs = Array.from(e.clipboardData.files || []).filter((f) => f.type.startsWith("image/"));
            if (imgs.length) { e.preventDefault(); addPhotos(imgs); }
          }}
          placeholder={"Paste the poem here, or add a photo above.\n\nLeave a blank line between stanzas."}
        />
        <p className="note">
          {stanzas.length ? `${stanzas.length} ${stanzas.length === 1 ? "stanza" : "stanzas"}, ${stanzas.flat().length} lines.` : "No text yet."}
          {changedText ? " The text changed, so learning starts again from stanza 1." : ""}
        </p>
        {by && p.notionOk && !p.poem && (
          <label className="ptoggle"><input type="checkbox" checked={toCal} onChange={(e) => setToCal(e.target.checked)} />Put the reciting day on the Calendar</label>
        )}
        {err && <div className="msg bad" role="alert">{err}</div>}
        <div className="actions">
          <button className="btn" type="button" disabled={!stanzas.length || !!busy} onClick={save}>{busy === "saving" ? "Saving…" : p.poem ? "Save" : "Add and start learning"}</button>
          <button className="btn ghost" type="button" disabled={!!busy} onClick={p.onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
