"use client";

import { useEffect, useRef, useState } from "react";
import { RATING_NAME, cardSides, deckCounts, leaf, nextCard, preview, typedDiff, typedRight, type FlashCard, type Limits, type Rating } from "@/lib/srs";
import Prose from "./Prose";
import { useArmed } from "./useArmed";

interface Props {
  deck: string;
  cards: FlashCard[];
  now: number;
  limits: Limits;
  buried: Set<string>;
  reviewedToday: number;
  paused: boolean; // a sheet is open over the screen
  canUndo: boolean;
  onAnswer: (c: FlashCard, r: Rating, ms: number) => void;
  onUndo: () => string | null;
  onEdit: (id: string) => void;
  onSuspend: (id: string) => void;
  onBury: (id: string) => void;
  onDelete: (id: string) => void;
  onBack: () => void;
}

const RATINGS: Rating[] = [1, 2, 3, 4];

// One card at a time: the question, Show answer, then Again, Hard, Good or Easy.
// Keys like Anki: space or enter shows the answer and then means Good, 1 to 4 answer,
// E edits, @ suspends, - buries, Ctrl+Z undoes, Esc goes back. A card with a typed answer
// (synonym cards) asks for the word first, checks it letter by letter, and then space or
// enter picks the suggested button: Good when it was right, Again when it wasn't.
export default function CardStudy(p: Props) {
  const [curId, setCurId] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const [typed, setTyped] = useState("");
  const [done, setDone] = useState(0); // answered this session, for mixing in new cards
  const [extraNew, setExtraNew] = useState(0);
  const [delArmed, armDel] = useArmed();
  const started = useRef(0);
  const answerRef = useRef<HTMLDivElement>(null);

  const lim = { ...p.limits, newPerDay: p.limits.newPerDay + extraNew };
  const cur = curId ? p.cards.find((c) => c.id === curId && !c.suspended && !p.buried.has(c.id)) || null : null;

  // Picks the next card whenever none is showing (after an answer, or when one comes due),
  // then keeps it until it is answered.
  const pick = cur ? null : nextCard(p.cards, p.deck, p.now, lim, p.buried, p.reviewedToday, done);
  if (pick && pick.id !== curId) { setCurId(pick.id); setShown(false); setTyped(""); }
  useEffect(() => { started.current = Date.now(); }, [curId]);

  const asks = !!cur?.answer; // type the answer first
  const right = asks && typedRight(typed, cur!.answer);
  const sug: Rating = asks && !right ? 1 : 3;

  function reveal() {
    setShown(true);
    requestAnimationFrame(() => answerRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  }
  function rate(r: Rating) {
    if (!cur || !shown) return;
    p.onAnswer(cur, r, Date.now() - started.current);
    setDone((d) => d + 1);
    setCurId(null);
  }
  function undo() {
    const id = p.onUndo();
    if (!id) return;
    setDone((d) => Math.max(0, d - 1));
    setCurId(id);
    setShown(false);
    setTyped("");
    started.current = Date.now();
  }

  // Keys stop while a sheet is open or a field has focus.
  useEffect(() => {
  const onKey = (e: KeyboardEvent) => {
    if (p.paused || e.altKey) return;
    const t = e.target as HTMLElement;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); return; }
    if (e.ctrlKey || e.metaKey) return;
    if (e.key === "Escape") { p.onBack(); return; }
    if (!cur) return;
    if (e.key === " " || e.key === "Enter") {
      if ((t?.tagName === "BUTTON" || t?.tagName === "A") && e.key === "Enter") return; // let a focused button act
      e.preventDefault();
      if (shown) rate(sug); else reveal();
    } else if (shown && "1234".includes(e.key)) { e.preventDefault(); rate(+e.key as Rating); }
    else if (e.key === "e" || e.key === "E") { e.preventDefault(); p.onEdit(cur.id); }
    else if (e.key === "@") { e.preventDefault(); p.onSuspend(cur.id); setCurId(null); }
    else if (e.key === "-") { e.preventDefault(); p.onBury(cur.id); setCurId(null); }
  };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });

  const n = deckCounts(p.cards, p.deck, p.now, lim, p.buried, p.reviewedToday);
  const which = !cur ? "" : cur.state === "new" ? "new" : cur.state === "review" ? "due" : "learn";
  const iv = cur && shown ? preview(cur, p.now) : null;
  const sides = cur ? cardSides(cur) : null;
  const moreNew = !cur && p.cards.some((c) => c.state === "new" && !c.suspended && (c.deck === p.deck || c.deck.startsWith(p.deck + "::")));

  return (
    <div className="fkstudyv">
      <div className="fkbar">
        <button className="btn ghost sm" type="button" onClick={p.onBack} aria-label="Back to the deck">← {leaf(p.deck)}</button>
        <div className="fkcounts" aria-label={`${n.new} new, ${n.learn} learning, ${n.due} to review`}>
          <span className={"n new" + (which === "new" ? " on" : "")}>{n.new}</span>
          <span className={"n learn" + (which === "learn" ? " on" : "")}>{n.learn}</span>
          <span className={"n due" + (which === "due" ? " on" : "")}>{n.due}</span>
        </div>
        <div className="actions">
          <button className="btn ghost sm" type="button" disabled={!p.canUndo} onClick={undo} title="Undo (Ctrl+Z)">Undo</button>
          {cur && <button className="btn ghost sm" type="button" onClick={() => p.onEdit(cur.id)} title="Edit (E)">Edit</button>}
          {cur && (
            <details className="fkmore">
              <summary className="btn ghost sm" aria-label="More">⋯</summary>
              <div className="fkmenu">
                <button type="button" onClick={(e) => { (e.currentTarget.closest("details") as HTMLDetailsElement).open = false; p.onBury(cur.id); setCurId(null); }}>Bury until tomorrow <kbd>-</kbd></button>
                <button type="button" onClick={(e) => { (e.currentTarget.closest("details") as HTMLDetailsElement).open = false; p.onSuspend(cur.id); setCurId(null); }}>Suspend <kbd>@</kbd></button>
                <button type="button" className="danger" onClick={() => { if (!delArmed) return armDel(); p.onDelete(cur.id); setCurId(null); }}>{delArmed ? "Tap again to delete" : "Delete card"}</button>
              </div>
            </details>
          )}
        </div>
      </div>

      {cur && sides ? (
        <>
          <div className="fkcard" onClick={() => { if (!shown && !getSelection()?.toString()) reveal(); }}>
            {cur.tags.includes("leech") && <span className="pill nd fkleech">Leech</span>}
            {cur.cloze && shown ? <Prose text={sides.a} /> : <Prose text={sides.q} />}
            {asks && !shown && (
              <input
                className="field fktype"
                autoFocus
                aria-label="Type the answer"
                placeholder="Type the answer, then Enter"
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                value={typed}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); reveal(); } else if (e.key === "Escape") (e.target as HTMLInputElement).blur(); }}
              />
            )}
            {asks && shown && (
              <div className={"fktyped " + (right ? "ok" : "bad")} aria-live="polite">
                {right ? <><b>✓</b> {cur.answer}</> : (
                  <>
                    <span className="typed" aria-label={"You typed " + (typed.trim() || "nothing")}>{typed.trim() ? typedDiff(typed, cur.answer).map((x, i) => <span key={i} className={x.ok ? "y" : "n"}>{x.ch}</span>) : <i>nothing typed</i>}</span>
                    <span className="arrow" aria-hidden="true">→</span>
                    <b>{cur.answer}</b>
                  </>
                )}
              </div>
            )}
            {!cur.cloze && shown && (
              <div ref={answerRef} className="fkans">
                <hr />
                <Prose text={sides.a || "*(no back)*"} />
              </div>
            )}
            {cur.cloze > 0 && shown && <div ref={answerRef} />}
            {!shown && !asks && <span className="fktap" aria-hidden="true">Tap or press space</span>}
          </div>
          <div className="fkanswer">
            {!shown ? (
              <button className="btn fkshow" type="button" onClick={reveal}>{asks ? "Check" : "Show answer"}</button>
            ) : (
              <div className="fkrate">
                {RATINGS.map((r) => (
                  <button key={r} type="button" className={"fkr r" + r + (asks && r === sug ? " sug" : "")} onClick={() => rate(r)} aria-label={`${RATING_NAME[r]}, again in ${iv?.[r]}`}>
                    <small>{iv?.[r]}</small>
                    <b>{RATING_NAME[r]}</b>
                    <kbd>{r}</kbd>
                  </button>
                ))}
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="card fkdone">
          <h1>Congratulations!</h1>
          <p>You have finished {leaf(p.deck)} for now.</p>
          {n.learn > 0 && <p className="note">{n.learn} learning {n.learn === 1 ? "card comes" : "cards come"} back later today. Stay on this screen and they appear when due.</p>}
          <div className="actions">
            <button className="btn" type="button" onClick={p.onBack}>Back to the deck</button>
            {moreNew && <button className="btn ghost" type="button" onClick={() => setExtraNew((x) => x + 10)}>Study 10 more new cards</button>}
          </div>
        </div>
      )}
    </div>
  );
}
