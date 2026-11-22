"use client";

import { useEffect, useState } from "react";
import { claudeErr } from "@/lib/client";
import { checkPrompt, cleanCheck, type CheckSet } from "@/lib/checkQuestions";
import Prose, { Maths } from "./Prose";
import { askTutor, UNDERSTOOD_EVENT } from "./TutorChat";

// "Check yourself", right after a Solve's solution: 3 quick questions about the exercise
// (tap an option, see if it's right and why), then "What didn't you get?": questions the
// student might still have, and a box for their own. Those go to the tutor chat.
// The questions are written once the solution is on the screen, as one small request,
// and kept for as long as the page is open, so switching tabs or panels keeps them.

type Got = { set: CheckSet } | { err: string };
const kept = new Map<string, Got>();
const running = new Map<string, Promise<Got>>();

async function load(key: string, prompt: string): Promise<Got> {
  try {
    const r = await fetch("/api/claude/json", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "checkq", prompt }) });
    const j = await r.json().catch(() => ({}));
    const set = r.ok ? cleanCheck(j.data) : null;
    const got: Got = set ? { set } : { err: r.ok ? "Claude couldn't write questions this time." : claudeErr(j.code) };
    if ("set" in got) kept.set(key, got);
    return got;
  } catch {
    return { err: "Something went wrong with the questions." };
  } finally {
    running.delete(key);
  }
}

const WORDS = {
  lt: { title: "Pasitikrink", sub: "3 greiti klausimai: ar supratai, kaip tai išspręsta?", right: "Teisingai!", wrong: "Ne visai.", explain: "Paaiškink man šį klausimą", clear: "Supratau", score: (n: number, t: number) => `${n} iš ${t} teisingai`, more: "Kiti klausimai", ask: "Ko nesupratai?", askSub: "Paspausk klausimą arba parašyk savo – atsakys tutorius.", ph: "Parašyk, kas neaišku…", send: "Klausti", writing: "Rašomi klausimai…", retry: "Bandyti dar kartą" },
  en: { title: "Check yourself", sub: "3 quick questions: did the solution make sense?", right: "Right!", wrong: "Not quite.", explain: "Explain this question to me", clear: "Understood", score: (n: number, t: number) => `${n} of ${t} right`, more: "New questions", ask: "What didn't you get?", askSub: "Tap a question or type your own – the tutor answers.", ph: "Type what isn't clear…", send: "Ask", writing: "Writing questions…", retry: "Try again" },
};

const LETTERS = ["A", "B", "C", "D"];

export default function CheckYourself({ subject, lang, exercise, solution, ready }: {
  subject: string;
  lang: "lt" | "en";
  exercise: string;
  solution: string;
  ready: boolean; // false until the whole solution is on the screen
}) {
  const w = WORDS[lang];
  const key = lang + "\u0000" + exercise + "\u0000" + solution;
  const [round, setRound] = useState(0); // bumped by "New questions"
  const [res, setRes] = useState<{ key: string; got: Got } | null>(null);
  const [picks, setPicks] = useState<{ key: string; at: Record<number, number> }>({ key, at: {} });
  const [draft, setDraft] = useState("");
  // What the student told the tutor they now understand ("q:1", or an ask's text).
  const [clear, setClear] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    const on = (e: Event) => { const t = (e as CustomEvent).detail; if (typeof t === "string") setClear((s) => new Set(s).add(key + "\u0000" + t)); };
    window.addEventListener(UNDERSTOOD_EVENT, on);
    return () => window.removeEventListener(UNDERSTOOD_EVENT, on);
  }, [key]);
  const isClear = (t: string) => clear.has(key + "\u0000" + t);
  const got = kept.get(key) || (res?.key === key ? res.got : null);
  const picked = picks.key === key ? picks.at : {};
  const setPicked = (i: number, k: number) => setPicks({ key, at: { ...picked, [i]: k } });

  useEffect(() => {
    if (!ready || !exercise || kept.has(key)) return;
    let live = true;
    let p = running.get(key);
    if (!p) { p = load(key, checkPrompt(subject, lang, exercise, solution)); running.set(key, p); }
    p.then((g) => { if (live) setRes({ key, got: g }); });
    return () => { live = false; };
  }, [ready, key, round, subject, lang, exercise, solution]);

  if (!ready || !exercise) return null;
  const again = () => { kept.delete(key); setRes(null); setPicks({ key, at: {} }); setRound((r) => r + 1); };
  const set = got && "set" in got ? got.set : null;
  const qs = set?.questions || [];
  const answered = qs.filter((_, i) => picked[i] !== undefined).length;
  const score = qs.filter((q, i) => picked[i] === q.right).length;

  function ask(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.trim()) return;
    askTutor(draft.trim(), "own:" + draft.trim());
    setDraft("");
  }

  return (
    <section className="ckbox" aria-label={w.title}>
      <div className="ckhead">
        <b>{w.title}</b>
        <span className="note">{w.sub}</span>
      </div>
      {!got && <div className="status"><span className="spin" aria-hidden="true" /><span>{w.writing}</span></div>}
      {got && "err" in got && (
        <p className="note">{got.err} <button type="button" className="linkbtn" onClick={again}>{w.retry}</button></p>
      )}
      {qs.length > 0 && (
        <ol className="cklist">
          {qs.map((q, i) => {
            const at = picked[i];
            const done = at !== undefined;
            const ok = at === q.right;
            return (
              <li key={i} className="ckq">
                <div className="ckqtext"><span className="cki">{i + 1}.</span><Prose text={q.q} /></div>
                <div className="ckopts" role="group" aria-label={`Question ${i + 1}`}>
                  {q.options.map((o, k) => (
                    <button
                      key={k}
                      type="button"
                      className={"ckopt" + (done && k === q.right ? " right" : "") + (done && k === at && !ok ? " wrong" : "")}
                      aria-pressed={at === k}
                      disabled={done}
                      onClick={() => setPicked(i, k)}
                    >
                      <span className="ckl">{LETTERS[k]}</span><Maths text={o} />
                    </button>
                  ))}
                </div>
                {done && (
                  <div className={"ckwhy " + (ok ? "ok" : "bad")} role="status">
                    <b>{ok ? w.right : w.wrong}</b>
                    {q.why && <Prose text={q.why} />}
                    {!ok && isClear("q:" + i) && <span className="ckclear">✓ {w.clear}</span>}
                    {!ok && !isClear("q:" + i) && (
                      <button
                        type="button"
                        className="linkbtn"
                        onClick={() => askTutor(lang === "lt"
                          ? `Nesupratau klausimo: „${q.q}“. Pasirinkau „${q.options[at]}“, bet teisinga „${q.options[q.right]}“. Paaiškink, kodėl.`
                          : `I didn't get this question: "${q.q}". I picked "${q.options[at]}", but the right one is "${q.options[q.right]}". Explain why.`, "q:" + i)}
                      >{w.explain}</button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {qs.length > 0 && answered === qs.length && (
        <div className="ckscore">
          <b>{w.score(score, qs.length)}</b>
          <button type="button" className="linkbtn" onClick={again}>{w.more}</button>
        </div>
      )}
      <div className="ckask">
        <b>{w.ask}</b>
        <span className="note">{w.askSub}</span>
        {set && set.asks.length > 0 && (
          <div className="ckasks">
            {set.asks.map((a) => (
              <button key={a} type="button" className={"fchip" + (isClear(a) ? " clear" : "")} onClick={() => askTutor(a, a)}>
                {isClear(a) && <span aria-label={w.clear}>✓</span>}<Maths text={a} />
              </button>
            ))}
          </div>
        )}
        <form className="ckform" onSubmit={ask}>
          <input className="field" value={draft} maxLength={4000} placeholder={w.ph} aria-label={w.ask} onChange={(e) => setDraft(e.target.value)} />
          <button type="submit" className="btn sm" disabled={!draft.trim()}>{w.send}</button>
        </form>
      </div>
    </section>
  );
}
