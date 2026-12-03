"use client";

import { useEffect, useRef, useState } from "react";
import { claudeErr } from "@/lib/client";
import {
  AREAS, EMPTY_WRITING, ESSAY_TYPES, PART_KEYS, PART_NAMES, VBE_CRITERIA, VBE_MAX, VBE_MIN_WORDS, WRITING_KEYS,
  cleanPartCheck, cleanReport, cleanTask, essayTaskPrompt, nextTaskSeed, partCheckPrompt, reportPrompt, vbeScore, words,
  type EssayPart, type EssayReport, type EssayTask, type PartCheck, type WriteMode, type WritingState,
} from "@/lib/engWriting";
import { photoError, readPhoto } from "@/lib/photos";
import { lsGet, lsSet } from "@/lib/storage";
import type { Photo } from "@/lib/types";
import TutorChat from "./TutorChat";
import { useArmed } from "./useArmed";

// English Writing: Opti gives a VBE essay task (topic, essay type and structure). The student writes it
// fully (one mark at the end) or part by part (feedback after each paragraph), then gets the VBE report.

const MAX_PHOTOS = 4;
const media = (p: Photo[]) => p.map((x) => ({ data: x.data, mediaType: x.mediaType }));

async function postJsonAnswer(body: object, signal: AbortSignal) {
  const r = await fetch("/api/claude/json", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  if (r.status === 401) location.replace("/login");
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(claudeErr(j.code));
  return j.data;
}

function Busy({ text }: { text: string }) {
  return <div className="status"><span className="spin" aria-hidden="true" /><span>{text}</span></div>;
}

const essayOf = (s: WritingState) => (s.mode === "full" ? s.full : PART_KEYS.map((k) => s.parts[k].trim()).filter(Boolean).join("\n\n"));

// ---------- the task card ----------

function TaskCard({ t, current }: { t: EssayTask; current: EssayPart | null }) {
  return (
    <div className="ewtask">
      <span className="ewtype">{ESSAY_TYPES[t.type].name}</span>
      <h2>{t.title}</h2>
      <p className="ewpaper">{t.task}</p>
      <div>
        <span className="eyebrow">About this essay</span>
        <p className="ewabout">{t.about} <b>{t.position}</b></p>
      </div>
      <div>
        <span className="eyebrow">Structure</span>
        <ol className="ewplan">
          {t.parts.map((p) => (
            <li key={p.key} className={current === p.key ? "on" : ""}>
              <div className="enhead"><b>{PART_NAMES[p.key]}</b><span className="note">about {p.words} words</span></div>
              <p>{p.what}</p>
              {p.include.length > 0 && <ul>{p.include.map((x, i) => <li key={i}>{x}</li>)}</ul>}
              {p.starter && <p className="ewstarter">{p.starter}</p>}
            </li>
          ))}
        </ol>
      </div>
      {t.linking.length > 0 && (
        <details className="ewmore">
          <summary>Linking phrases</summary>
          <ul>{t.linking.map((l, i) => <li key={i}><b>{l.phrase}</b> <span className="note">{l.use}</span></li>)}</ul>
        </details>
      )}
      {t.vocab.length > 0 && (
        <details className="ewmore">
          <summary>Topic words</summary>
          <ul>{t.vocab.map((v, i) => <li key={i}><b>{v.word}</b> <span className="note">{v.meaning}{v.lt ? ` (LT: ${v.lt})` : ""}</span></li>)}</ul>
        </details>
      )}
    </div>
  );
}

// ---------- feedback on one part ----------

function Fixes({ list }: { list: PartCheck["fixes"] }) {
  return <ul className="enfix">{list.map((f, i) => <li key={i}>{f.quote && <s>{f.quote}</s>} <b>{f.better}</b><span className="note">{f.problem}</span></li>)}</ul>;
}
function Upgrades({ list }: { list: PartCheck["vocab"] }) {
  return <ul className="envocab">{list.map((v, i) => <li key={i}><span>{v.plain}</span><span aria-hidden="true">→</span><b>{v.better}</b><span className="note">{v.why}</span></li>)}</ul>;
}

function PartCheckView({ c }: { c: PartCheck }) {
  const [more, setMore] = useState(false);
  return (
    <div className="encheck">
      <div className="enscore"><b>{c.score}<small>/10</small></b><p>{c.summary}</p></div>
      {c.good.length > 0 && <div><span className="eyebrow">Done well</span><ul className="engood">{c.good.map((g, i) => <li key={i}>{g}</li>)}</ul></div>}
      {c.fixes.length > 0 && <div><span className="eyebrow">Fix these</span><Fixes list={c.fixes} /></div>}
      {c.vocab.length > 0 && <div><span className="eyebrow">Better words</span><Upgrades list={c.vocab} /></div>}
      {c.tips.length > 0 && <div><span className="eyebrow">Tips</span><ul className="engood">{c.tips.map((g, i) => <li key={i}>{g}</li>)}</ul></div>}
      {c.improved && (more ? <div className="enbetter"><span className="eyebrow">The same paragraph, stronger</span><p>{c.improved}</p><button className="linkbtn" type="button" onClick={() => setMore(false)}>Hide</button></div>
        : <button className="linkbtn" type="button" style={{ alignSelf: "flex-start" }} onClick={() => setMore(true)}>Show a stronger version of this paragraph</button>)}
    </div>
  );
}

// ---------- the final report ----------

const RATING = { strong: "Strong", ok: "OK", weak: "Needs work" } as const;

function ReportView({ r, n, s }: { r: EssayReport; n: number; s: WritingState }) {
  const { total, raw, len } = vbeScore(r, n);
  return (
    <section className="ewreport" aria-label="Your result">
      <div className="ewtotal">
        <div className="ewbig"><b>{total}</b><small>/{VBE_MAX}</small></div>
        <div>
          <span className="eyebrow">Your VBE score (estimate)</span>
          <p>{r.summary}</p>
        </div>
      </div>
      <p className={"note ewlen" + (len.minus || len.zero ? " bad" : "")}>
        {r.offTopic ? "The essay doesn't answer the topic, so the VBE gives it 0. " : ""}{len.note}{len.minus && !r.offTopic && !len.zero ? ` (${raw} − ${len.minus} = ${total})` : ""}
      </p>
      <ul className="encrit">
        {VBE_CRITERIA.map((c) => {
          const x = r.criteria.find((k) => k.key === c.key)!;
          return (
            <li key={c.key}>
              <div className="enrow"><b>{c.name}</b><span className="note">{c.lt}</span><span className="note" style={{ marginLeft: "auto" }}>{x.score}/{c.max}</span></div>
              <div className="enbar" aria-hidden="true"><i style={{ width: (x.score / c.max) * 100 + "%" }} /></div>
              <span className="note">{x.comment}</span>
            </li>
          );
        })}
      </ul>
      {r.mistakes.length > 0 && (
        <div>
          <span className="eyebrow">Your main mistakes</span>
          <ol className="ewmist">
            {r.mistakes.map((m, i) => (
              <li key={i}>
                <b>{m.title}</b>
                {(m.quote || m.better) && <span className="ewfixline">{m.quote && <s>{m.quote}</s>}{m.better && <em>{m.better}</em>}</span>}
                <span className="note">{m.why}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
      {r.areas.length > 0 && (
        <div>
          <span className="eyebrow">Feedback</span>
          <ul className="ewareas">
            {r.areas.map((a) => (
              <li key={a.key}>
                <div className="enhead"><b>{AREAS.find((x) => x.key === a.key)!.name}</b><span className={"ewrate " + a.rating}>{RATING[a.rating]}</span></div>
                <p>{a.comment}</p>
                {a.examples.length > 0 && <ul>{a.examples.map((e, i) => <li key={i}>{e}</li>)}</ul>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {s.mode === "parts" && Object.keys(s.checks).length > 0 && (
        <div>
          <span className="eyebrow">Your paragraphs</span>
          <ul className="ewparts">{PART_KEYS.map((k) => s.checks[k] && <li key={k}><span>{PART_NAMES[k]}</span><b>{s.checks[k]!.score}/10</b></li>)}</ul>
        </div>
      )}
      {r.good.length > 0 && <div><span className="eyebrow">Done well</span><ul className="engood">{r.good.map((g, i) => <li key={i}>{g}</li>)}</ul></div>}
      {r.vocab.length > 0 && <div><span className="eyebrow">Better words</span><Upgrades list={r.vocab} /></div>}
      {r.fixes.length > 0 && <details className="ewmore"><summary>All other corrections ({r.fixes.length})</summary><Fixes list={r.fixes} /></details>}
      {r.next.length > 0 && <div><span className="eyebrow">Practise next</span><ul className="engood">{r.next.map((g, i) => <li key={i}>{g}</li>)}</ul></div>}
      {r.model && (
        <details className="ewmore">
          <summary>Your essay as a {VBE_MAX}/{VBE_MAX} answer</summary>
          <div className="ewmodel">{r.model.split(/\n\s*\n/).map((p, i) => <p key={i}>{p}</p>)}</div>
        </details>
      )}
    </section>
  );
}

// ---------- the Writing skill ----------

type Job = "task" | "report" | EssayPart;

export default function EngWriting({ claudeOk, onTimer }: { claudeOk: boolean; onTimer: (l: string) => void }) {
  const [s, setS] = useState<WritingState>(() => ({ ...EMPTY_WRITING, ...lsGet<Partial<WritingState>>(WRITING_KEYS.state, {}) }));
  const [busy, setBusy] = useState<Partial<Record<Job, boolean>>>({});
  const [errs, setErrs] = useState<Partial<Record<Job, string>>>({});
  const [pics, setPics] = useState<Partial<Record<EssayPart, Photo>>>({});
  const [fullPics, setFullPics] = useState<Photo[]>([]);
  const [newArmed, armNew] = useArmed();
  const ctls = useRef<AbortController[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const picFor = useRef<EssayPart | "full">("full");
  const reportRef = useRef<HTMLDivElement>(null);
  useEffect(() => { lsSet(WRITING_KEYS.state, s); }, [s]);
  useEffect(() => () => ctls.current.forEach((c) => c.abort()), []);
  const ctl = () => { const c = new AbortController(); ctls.current.push(c); return c; };
  const up = (p: Partial<WritingState>) => setS((x) => ({ ...x, ...p }));
  const setPart = (k: EssayPart, t: string) => setS((x) => ({ ...x, parts: { ...x.parts, [k]: t } }));
  const run = (k: Job, on: boolean) => setBusy((b) => ({ ...b, [k]: on }));
  const fail = (k: Job, m: string) => setErrs((e) => ({ ...e, [k]: m }));
  const t = s.task;
  const total = words(essayOf(s));
  const started = !!(s.full.trim() || PART_KEYS.some((k) => s.parts[k].trim()) || s.report);

  async function newTask() {
    if (busy.task) return;
    if (!claudeOk) return fail("task", claudeErr("no_key"));
    const seed = nextTaskSeed(t?.type ?? null);
    const recent = lsGet<string[]>(WRITING_KEYS.recent, []);
    run("task", true); fail("task", "");
    try {
      const task = cleanTask(await postJsonAnswer({ kind: "essaytask", prompt: essayTaskPrompt(seed.type, seed.area, recent) }, ctl().signal), seed.type);
      if (!task) throw new Error("Opti couldn't read the task Claude wrote. Try again.");
      setS({ ...EMPTY_WRITING, task });
      setPics({}); setFullPics([]); setErrs({});
      lsSet(WRITING_KEYS.recent, [task.title, ...recent.filter((x) => x !== task.title)].slice(0, 12));
      onTimer("Writing: " + task.title);
    } catch (e) {
      if ((e as Error).name !== "AbortError") fail("task", (e as Error).message);
    } finally {
      run("task", false);
    }
  }

  async function checkPart(k: EssayPart) {
    if (!t || busy[k]) return;
    if (!claudeOk) return fail(k, claudeErr("no_key"));
    const pic = pics[k];
    run(k, true); fail(k, "");
    onTimer("Writing: " + t.title);
    try {
      const c = cleanPartCheck(await postJsonAnswer({ kind: "essaycheck", prompt: partCheckPrompt(t, k, s.parts, !!pic), images: pic ? media([pic]) : [] }, ctl().signal));
      if (!c) throw new Error("Opti couldn't read Claude's feedback. Try again.");
      setS((x) => ({ ...x, checks: { ...x.checks, [k]: c }, ...(c.read && (pic || !x.parts[k].trim()) ? { parts: { ...x.parts, [k]: c.read } } : {}) }));
      if (pic && c.read) setPics((p) => ({ ...p, [k]: undefined }));
    } catch (e) {
      if ((e as Error).name !== "AbortError") fail(k, (e as Error).message);
    } finally {
      run(k, false);
    }
  }

  async function finish() {
    if (!t || !s.mode || busy.report) return;
    if (!claudeOk) return fail("report", claudeErr("no_key"));
    const photos = s.mode === "full" ? fullPics : [];
    run("report", true); fail("report", "");
    onTimer("Writing: " + t.title);
    setTimeout(() => reportRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    try {
      const r = cleanReport(await postJsonAnswer({ kind: "essayreport", prompt: reportPrompt(t, essayOf(s), s.mode, photos.length), images: media(photos) }, ctl().signal));
      if (!r) throw new Error("Opti couldn't read Claude's marking. Try again.");
      const text = r.read && (photos.length || !s.full.trim()) && s.mode === "full" ? r.read : null;
      setS((x) => ({ ...x, report: r, reportWords: words(text ?? essayOf(x)), ...(text ? { full: text } : {}) }));
      if (text) setFullPics([]);
    } catch (e) {
      if ((e as Error).name !== "AbortError") fail("report", (e as Error).message);
    } finally {
      run("report", false);
    }
  }

  async function addPic(files: FileList | null) {
    const k = picFor.current;
    for (const f of Array.from(files || [])) {
      try {
        const p = await readPhoto(f);
        if (k === "full") setFullPics((x) => (x.length < MAX_PHOTOS ? x.concat(p) : x));
        else setPics((x) => ({ ...x, [k]: p }));
      } catch (e) { fail(k === "full" ? "report" : k, photoError(e)); }
      if (k !== "full") break;
    }
  }
  const pickPic = (k: EssayPart | "full") => { picFor.current = k; if (fileRef.current) { fileRef.current.multiple = k === "full"; fileRef.current.click(); } };

  // ---- no task yet ----
  if (!t) {
    return (
      <div className="enpane">
        <div className="enempty ewstart">
          <b>Your VBE essay</b>
          <p className="note enintro">Opti picks a topic and the essay type, opinion, for and against, or cause and effect, like a real VBE writing task, and shows you how to build it. You only choose how to write it.</p>
          <button className="btn" type="button" disabled={!!busy.task} onClick={newTask}>Give me a task</button>
          {busy.task && <Busy text="Writing your task…" />}
          {errs.task && <div className="msg bad" role="alert">{errs.task}</div>}
        </div>
      </div>
    );
  }

  const step = Math.min(s.step, 3);
  const allChecked = PART_KEYS.every((k) => s.checks[k]);
  const current = s.mode === "parts" && !s.report ? PART_KEYS[step] : null;
  const pickMode = (m: WriteMode) => {
    up({ mode: m, report: null });
    if (m === "full" && !s.full.trim() && PART_KEYS.some((k) => s.parts[k].trim())) up({ mode: m, report: null, full: essayOf({ ...s, mode: "parts" }) });
  };

  return (
    <div className="enpane">
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { addPic(e.target.files); e.target.value = ""; }} />
      <div className="engrid ewgrid">
        <div className="encol">
          <TaskCard t={t} current={current} />
          <div className="enrow">
            <button className="btn ghost sm" type="button" disabled={!!busy.task} onClick={() => (started && !newArmed ? armNew() : newTask())}>
              {started && newArmed ? "Tap again: this essay will be cleared" : "Give me another task"}
            </button>
          </div>
          {busy.task && <Busy text="Writing a new task…" />}
          {errs.task && <div className="msg bad" role="alert">{errs.task}</div>}
        </div>

        <div className="encol">
          {!s.mode ? (
            <div className="ewmodes">
              <b>How do you want to write it?</b>
              <button type="button" className="enskill" onClick={() => pickMode("full")}>
                <b>Fully <span className="go" aria-hidden="true">→</span></b>
                <small className="note">Write the whole essay like in the exam, then get your VBE score and feedback.</small>
              </button>
              <button type="button" className="enskill" onClick={() => pickMode("parts")}>
                <b>Part by part <span className="go" aria-hidden="true">→</span></b>
                <small className="note">Introduction, body 1, body 2, conclusion: feedback after each part, then your VBE score.</small>
              </button>
            </div>
          ) : (
            <>
              <div className="enhead">
                <h2>{s.mode === "full" ? "Writing it fully" : "Part by part"} <span className="note">· {total} / {VBE_MIN_WORDS}+ words</span></h2>
                {!s.report && <button className="linkbtn" type="button" onClick={() => pickMode(s.mode === "full" ? "parts" : "full")}>{s.mode === "full" ? "Write part by part instead" : "Write it fully instead"}</button>}
              </div>
              <div className="enbar" aria-hidden="true"><i style={{ width: Math.min(100, (total / VBE_MIN_WORDS) * 100) + "%" }} /></div>

              {s.mode === "full" && (
                <section className="enpart">
                  <label className="lbl" htmlFor="ewFull">Your essay</label>
                  <p className="note">Follow the structure on the left: four paragraphs with an empty line between them. You can also add photos of a handwritten essay.</p>
                  <textarea className="field area ewfull" id="ewFull" rows={16} placeholder={fullPics.length ? "Opti reads your photos when you finish." : "Write your essay here…"} value={s.full} onChange={(e) => up({ full: e.target.value })} />
                  {fullPics.length > 0 && (
                    <ul className="thumbs" aria-label="Photos of your essay">
                      {fullPics.map((p, i) => (
                        <li key={i}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={p.preview} alt={`Photo ${i + 1}`} />
                          <button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => setFullPics(fullPics.filter((_, k) => k !== i))}>×</button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="enrow">
                    <button className="btn" type="button" disabled={!!busy.report || (!s.full.trim() && !fullPics.length)} onClick={finish}>{s.report ? "Mark it again" : "Finish and get my score"}</button>
                    {fullPics.length < MAX_PHOTOS && <button className="btn ghost sm" type="button" onClick={() => pickPic("full")}>Add photo</button>}
                  </div>
                </section>
              )}

              {s.mode === "parts" && PART_KEYS.map((k, i) => {
                const plan = t.parts[i];
                const c = s.checks[k];
                const pic = pics[k];
                if (i > step && !c) return <div key={k} className="ewlocked"><b>{PART_NAMES[k]}</b><span className="note">Opens after {PART_NAMES[PART_KEYS[i - 1]].toLowerCase()}</span></div>;
                return (
                  <section key={k} className={"enpart" + (i === step && !s.report ? " now" : "")}>
                    <div className="enhead">
                      <label className="lbl" htmlFor={"ew-" + k}>{PART_NAMES[k]}</label>
                      <span className="note">{words(s.parts[k])} / ~{plan.words} words{c ? ` · ${c.score}/10` : ""}</span>
                    </div>
                    {i === step && !c && <p className="note">{plan.what}</p>}
                    <textarea className="field area" id={"ew-" + k} rows={i === step ? 6 : 4} placeholder={pic ? "Opti reads your photo when you check it." : plan.starter || "Write this part…"} value={s.parts[k]} onChange={(e) => setPart(k, e.target.value)} />
                    {pic && (
                      <ul className="thumbs" aria-label={`Photo of the ${PART_NAMES[k].toLowerCase()}`}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <li><img src={pic.preview} alt={`Photo of the ${PART_NAMES[k].toLowerCase()}`} /><button type="button" aria-label="Remove photo" onClick={() => setPics((x) => ({ ...x, [k]: undefined }))}>×</button></li>
                      </ul>
                    )}
                    <div className="enrow">
                      <button className={"btn" + (c ? " ghost sm" : " sm")} type="button" disabled={!!busy[k] || (!s.parts[k].trim() && !pic)} onClick={() => checkPart(k)}>{c ? "Check again" : "Check this part"}</button>
                      {!pic && <button className="btn ghost sm" type="button" onClick={() => pickPic(k)}>Add photo</button>}
                      {c && i === step && i < 3 && !s.report && <button className="btn sm" type="button" onClick={() => up({ step: i + 1 })}>Next: {PART_NAMES[PART_KEYS[i + 1]]} →</button>}
                    </div>
                    {busy[k] && <Busy text={`Reading your ${PART_NAMES[k].toLowerCase()}…`} />}
                    {errs[k] && <div className="msg bad" role="alert">{errs[k]}</div>}
                    {c && !busy[k] && (i === step && !s.report ? <PartCheckView c={c} /> : (
                      <details className="ewmore"><summary>Feedback on this part ({c.score}/10)</summary><PartCheckView c={c} /></details>
                    ))}
                  </section>
                );
              })}

              {s.mode === "parts" && allChecked && (
                <section className="enpart all">
                  <b>All four parts are done</b>
                  <p className="note">Now Opti marks the whole essay like a VBE examiner.</p>
                  <div className="enrow"><button className="btn" type="button" disabled={!!busy.report} onClick={finish}>{s.report ? "Mark it again" : "Get my final score"}</button></div>
                </section>
              )}

              <div ref={reportRef}>
                {busy.report && <Busy text="Marking your essay like a VBE examiner… this can take a minute." />}
                {errs.report && <div className="msg bad" role="alert">{errs.report}</div>}
                {s.report && !busy.report && <ReportView r={s.report} n={s.reportWords} s={s} />}
              </div>
              {s.report && !busy.report && (
                <div className="enrow"><button className="btn" type="button" disabled={!!busy.task} onClick={newTask}>Next essay: give me a new task</button></div>
              )}
            </>
          )}
        </div>
      </div>
      <TutorChat
        calc={false}
        subject="English writing"
        lang="en"
        chatKey={"vbe:" + t.title}
        exercise={`VBE writing task (${ESSAY_TYPES[t.type].name}): ${t.task}`}
        solution={[t.parts.map((p) => `${PART_NAMES[p.key]}: ${p.what}`).join("\n"), essayOf(s) && `[The student's essay so far]\n${essayOf(s)}`].filter(Boolean).join("\n\n")}
        ready
        asks={["Give me an idea for an argument", "Is my argument strong enough?", "Help me write a topic sentence", "Give me an example I can use"]}
      />
    </div>
  );
}
