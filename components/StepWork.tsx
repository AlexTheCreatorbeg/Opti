"use client";

import { useRef, useState } from "react";
import { unlinked, type StepWork as Work } from "@/lib/stepWork";
import Prose from "./Prose";

// Every step explained: Teorija on the left (each rule: what it is, when to use it, a mini
// example), Sprendimas on the right with every step naming the rule it uses, then Patikra.
// Tapping a step's rule number lights that rule up; tapping a rule lights the steps using it.
export default function StepWork({ work, partLabel }: { work: Work; partLabel: (id: string) => string }) {
  const [on, setOn] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const gaps = unlinked(work);

  function show(id: string) {
    setOn((x) => (x === id ? null : id));
    box.current?.querySelector(`[data-rule="${id}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  // The part a step belongs to: its own, or the last one named before it.
  const partAt = (i: number) => work.steps.slice(0, i + 1).reduce((p, t) => t.part || p, "");
  return (
    <div className="swork" ref={box}>
      <section className="swcol" aria-label="Teorija">
        <h2>Teorija</h2>
        <ol className="swrules">
          {work.theory.map((t) => (
            <li key={t.id} data-rule={t.id} className={"swrule" + (on === t.id ? " on" : "")}>
              <button type="button" className="swnum" aria-pressed={on === t.id} onClick={() => show(t.id)} title="Show the steps that use it">{t.id}</button>
              <div className="swbody">
                <b>{t.name}</b>
                <Prose text={t.what} />
                {t.when && <div className="swwhen"><span>Kada naudoti</span><Prose text={t.when} /></div>}
                {t.example && <div className="swex"><span>Pvz.</span><Prose text={t.example} /></div>}
              </div>
            </li>
          ))}
        </ol>
      </section>
      <section className="swcol" aria-label="Sprendimas">
        <h2>Sprendimas</h2>
        {gaps > 0 && <div className="msg warn" role="status">{gaps === 1 ? "One step doesn't" : `${gaps} steps don't`} name a rule from Teorija. Ask the tutor below what it uses.</div>}
        <ol className="swsteps">
          {work.steps.map((t, i) => {
            const head = t.part && t.part !== partAt(i - 1) ? partLabel(t.part) : "";
            const lit = !!on && t.uses.includes(on);
            return (
              <li key={i} className={"swstep" + (lit ? " on" : "") + (on && !lit ? " dim" : "") + (t.uses.length ? "" : " gap")}>
                {head && <p className="swpart">{head}</p>}
                <div className="swline">
                  <span className="swi">{i + 1}.</span>
                  <div className="swtext">
                    <Prose text={t.text} />
                    <div className="swuses">
                      {t.uses.length ? <>
                        <span>naudojam</span>
                        {t.uses.map((u) => (
                          <button key={u} type="button" className={"swref" + (on === u ? " on" : "")} onClick={() => show(u)} title={work.theory.find((r) => r.id === u)?.name}>{u}</button>
                        ))}
                        <span>{t.uses.length > 1 ? "taisykles" : "taisyklę"}</span>
                      </> : <span className="bad">no rule named</span>}
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
        {work.answer && <div className="smans"><b>Atsakymas</b><Prose text={work.answer} /></div>}
        {work.check.length > 0 && (
          <div className="smhint swcheck">
            <b>Patikra</b>
            <Prose text={work.check.map((c) => "- " + c).join("\n")} />
          </div>
        )}
      </section>
    </div>
  );
}
