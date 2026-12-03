"use client";

import { useState } from "react";
import { unlinked, type StepWork as Work } from "@/lib/stepWork";
import Prose, { Maths } from "./Prose";

// The rules part of the General solution: Teorija, kept short: each rule shows its name
// and what it is; "when to use it" and the mini example open on tap (or when the rule is
// lit). Tapping a rule's number lights up the example's steps that use it; tapping a
// step's rule lights up the rule.
export function Rules({ work, on, onPick }: { work: Work; on: string | null; onPick: (id: string, from: Element) => void }) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const flip = (id: string) => setOpen((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <div className="smhint">
      <b>Teorija</b>
      <ol className="swrules">
        {work.theory.map((t) => (
          <li key={t.id} data-rule={t.id} className={"swrule" + (on === t.id ? " on" : "")}>
            <button type="button" className="swnum" aria-pressed={on === t.id} onClick={(e) => onPick(t.id, e.currentTarget)} title="Show the steps that use it">{t.id}</button>
            <div className="swbody">
              <b><Maths text={t.name} /></b>
              <Prose text={t.what} />
              {(t.when || t.example) && (open.has(t.id) || on === t.id ? <>
                {t.when && <div className="swwhen"><span>Kada naudoti</span><Prose text={t.when} /></div>}
                {t.example && <div className="swex"><span>Pvz.</span><Prose text={t.example} /></div>}
                {on !== t.id && <button type="button" className="swmore" onClick={() => flip(t.id)}>Less</button>}
              </> : <button type="button" className="swmore" onClick={() => flip(t.id)}>When to use it + example</button>)}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

// The really simple example in a few big steps: each has a title (where you are), the
// small moves as one chain, one short why, and the rules it uses by name. Then Patikra.
export function Example({ work, on, onPick }: { work: Work; on: string | null; onPick: (id: string, from: Element) => void }) {
  const gaps = unlinked(work);
  return (
    <div className="smhint smeasy">
      <b>Really simple example</b>
      {work.example && <Prose text={work.example} />}
      {gaps > 0 && <p className="note bad">{gaps === 1 ? "One step doesn't" : `${gaps} steps don't`} name a rule. Ask the tutor what it uses.</p>}
      <ol className="swsteps">
        {work.steps.map((t, i) => {
          const lit = !!on && t.uses.includes(on);
          return (
            <li key={i} className={"swstep" + (lit ? " on" : "") + (on && !lit ? " dim" : "") + (t.uses.length ? "" : " gap")}>
              <div className="swline">
                <span className="swi">{i + 1}</span>
                <div className="swtext">
                  {t.title && <b className="swtitle"><Maths text={t.title} /></b>}
                  <Prose text={t.text} />
                  {t.why && <div className="swwhy"><Prose text={t.why} /></div>}
                  <div className="swuses">
                    {t.uses.length ? <>
                      <span>naudojam</span>
                      {t.uses.map((u) => {
                        const name = work.theory.find((r) => r.id === u)?.name;
                        return (
                          <button key={u} type="button" className={"swtag" + (on === u ? " on" : "")} onClick={(e) => onPick(u, e.currentTarget)} title="Show this rule">
                            <span className="swref">{u}</span>{name && <Maths text={name} />}
                          </button>
                        );
                      })}
                    </> : <span className="bad">no rule named</span>}
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      {work.check.length > 0 && (
        <div className="swcheck">
          <span>Patikra</span>
          <Prose text={work.check.map((c) => "- " + c).join("\n")} />
        </div>
      )}
    </div>
  );
}

// Which rule is lit, shared by Rules and Example; picking one scrolls the rule into view.
export function useRulePick() {
  const [on, setOn] = useState<string | null>(null);
  const pick = (id: string, from: Element) => {
    setOn((x) => (x === id ? null : id));
    from.closest(".smside")?.querySelector(`[data-rule="${id}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };
  return { on, pick };
}
