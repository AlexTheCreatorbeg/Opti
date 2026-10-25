"use client";

import { useEffect, useRef, useState } from "react";
import { CODE_RE, CUSTOM_KINDS, FEATURES, MODES, PALETTE, featureInfo, modeInfo, subjectMode, suggestCode, type Feature, type Mode, type Subject, type SubjectKind } from "@/lib/subjects";
import { useArmed } from "./useArmed";

// Makes a new subject, or changes or deletes one the student made. Saved to the
// Subjects database in Notion so it shows up on every device.
export default function SubjectEditor({ subject, subjects, mode: startMode, startName = "", onSaved, onDeleted, onClose }: {
  subject: Subject | null; // null: a new subject
  subjects: Subject[];
  mode: Mode; // for a new one: the mode it starts in
  startName?: string; // a suggested name, e.g. from the Explore examples
  onSaved: (s: Subject) => void;
  onDeleted: (s: Subject) => void;
  onClose: () => void;
}) {
  const others = subjects.filter((s) => s.code !== subject?.code);
  const taken = new Set(others.map((s) => s.code));
  const [mode, setMode] = useState<Mode>(subject ? subjectMode(subject) : startMode);
  const [name, setName] = useState(subject?.name || startName);
  const thing = modeInfo(mode).thing;
  const [code, setCode] = useState(subject?.code || "");
  const [codeTouched, setCodeTouched] = useState(!!subject);
  const [color, setColor] = useState(subject?.color || PALETTE.find((c) => !subjects.some((s) => s.color === c)) || PALETTE[0]);
  const [kind, setKind] = useState<SubjectKind | "">(subject?.kind || "");
  const [lang, setLang] = useState<"lt" | "en">(subject?.lang || "lt");
  const [features, setFeatures] = useState<Feature[]>(subject?.features || ["solve", "conspect", "cards"]);
  const [tt, setTt] = useState(subject?.tt || "");
  const [notes, setNotes] = useState(subject?.notes || "");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState<"" | "save" | "delete">("");
  const [delArmed, armDel] = useArmed();
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => { boxRef.current?.querySelector<HTMLInputElement>("#subjName")?.focus(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const shownCode = codeTouched ? code : suggestCode(name, taken);
  const toggle = (f: Feature) => setFeatures((cur) => (cur.includes(f) ? cur.filter((x) => x !== f) : FEATURES.map((x) => x.key).filter((k) => k === f || cur.includes(k))));

  // The first thing that stops saving, in words; "" when it can be saved.
  const problem = !name.trim()
    ? `Give the ${thing} a name.`
    : !CODE_RE.test(shownCode)
      ? "The short code needs 2 to 5 letters or digits, e.g. BIO."
      : taken.has(shownCode)
        ? `${shownCode} is already used. Pick a different code.`
        : others.some((s) => s.name.toLowerCase() === name.trim().toLowerCase())
          ? `You already have a ${thing} called ${name.trim()}.`
          : !kind
            ? `Pick what kind of ${thing} it is.`
            : !features.length
              ? "Switch on at least one feature."
              : "";

  async function send(method: "POST" | "PATCH" | "DELETE", body?: object) {
    const r = await fetch(subject?.id ? "/api/subjects/" + subject.id : "/api/subjects", {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    }).catch(() => null);
    if (!r) throw new Error("Couldn't reach Opti's server. Is it running?");
    if (r.status === 401) location.replace("/login");
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "Saving failed. Try again.");
    return j;
  }

  async function save() {
    if (problem) return setErr(problem);
    setBusy("save");
    setErr("");
    try {
      const j = await send(subject?.id ? "PATCH" : "POST", { name: name.trim(), code: shownCode, color, kind, lang, features, tt: mode === "school" ? tt.trim() : "", notes: notes.trim(), mode });
      onSaved(j.subject as Subject);
    } catch (e) {
      setErr((e as Error).message);
      setBusy("");
    }
  }

  async function remove() {
    if (!subject?.id) return;
    if (!delArmed) return armDel();
    setBusy("delete");
    setErr("");
    try {
      await send("DELETE");
      onDeleted(subject);
    } catch (e) {
      setErr((e as Error).message);
      setBusy("");
    }
  }

  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="subjTitle" ref={boxRef}>
        <div className="outhead">
          <h1 id="subjTitle">{subject ? `Edit ${subject.code}` : `New ${thing}`}</h1>
          <button type="button" className="x" aria-label="Close" disabled={!!busy} onClick={onClose}>×</button>
        </div>

        <fieldset className="sedset">
          <legend className="lbl">Where it belongs</legend>
          <div className="seg" role="group" aria-label="Mode">
            {MODES.map((m) => (
              <button key={m.key} type="button" aria-pressed={mode === m.key} onClick={() => setMode(m.key)}>{m.name} <span className="segsub">· {m.desc}</span></button>
            ))}
          </div>
        </fieldset>

        <div className="sedrow">
          <div className="sedfield" style={{ flex: 3 }}>
            <label className="lbl" htmlFor="subjName">Name</label>
            <input className="field" id="subjName" type="text" autoComplete="off" maxLength={40} placeholder={mode === "explore" ? "e.g. Spanish, Investing, Python" : "e.g. Biologija"} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="sedfield" style={{ flex: 1, minWidth: 110 }}>
            <label className="lbl" htmlFor="subjCode">Short code</label>
            <input
              className="field"
              id="subjCode"
              type="text"
              autoComplete="off"
              maxLength={5}
              placeholder="BIO"
              disabled={!!subject}
              value={shownCode}
              onChange={(e) => { setCodeTouched(true); setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "")); }}
            />
          </div>
        </div>
        {subject && <p className="note" style={{ marginTop: -8 }}>The code stays the same, so the homework and notes filed under {subject.code} keep their subject.</p>}

        <fieldset className="sedset">
          <legend className="lbl">Colour</legend>
          <div className="swatches">
            {PALETTE.map((c) => (
              <button key={c} type="button" className="swpick" aria-pressed={color === c} aria-label={"Colour " + c} style={{ background: c }} onClick={() => setColor(c)} />
            ))}
          </div>
        </fieldset>

        <fieldset className="sedset">
          <legend className="lbl">What kind of {thing} is it?</legend>
          <p className="note">This sets how Claude helps: with formulas, units, facts or grammar.</p>
          <div className="kinds">
            {CUSTOM_KINDS.map((k) => (
              <label key={k.key} className={"kindopt" + (kind === k.key ? " on" : "")}>
                <input type="radio" name="subjKind" value={k.key} checked={kind === k.key} onChange={() => setKind(k.key)} />
                <span><b>{k.name}</b><small>{k.desc}</small><small className="eg">{k.eg}</small></span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="sedset">
          <legend className="lbl">Claude answers in</legend>
          <div className="seg" role="group" aria-label="Answer language">
            <button type="button" aria-pressed={lang === "lt"} onClick={() => setLang("lt")}>Lithuanian</button>
            <button type="button" aria-pressed={lang === "en"} onClick={() => setLang("en")}>English</button>
          </div>
        </fieldset>

        <fieldset className="sedset">
          <legend className="lbl">Features</legend>
          <ul className="ptlist">
            {FEATURES.map((f) => (
              <li key={f.key} className={features.includes(f.key) ? "on" : ""}>
                <label>
                  <input type="checkbox" checked={features.includes(f.key)} onChange={() => toggle(f.key)} />
                  <span className="pthead"><b>{featureInfo(f.key, mode).name}</b><span className="meta">{featureInfo(f.key, mode).desc}</span></span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>

        {mode === "school" && <div className="sedfield">
          <label className="lbl" htmlFor="subjTt">Name in your timetable <span style={{ color: "var(--muted)", fontWeight: 400 }}>(optional)</span></label>
          <input className="field" id="subjTt" type="text" autoComplete="off" maxLength={40} placeholder={name.trim() ? `e.g. ${name.trim().slice(0, 6).toLowerCase()}` : "e.g. biolog"} value={tt} onChange={(e) => setTt(e.target.value)} />
          <p className="note">Part of how the lesson is written in your timetable, so Suggested homework knows when your next lesson is. Empty: Opti looks for the name.</p>
        </div>}

        <div className="sedfield">
          <label className="lbl" htmlFor="subjNotes">Instructions for Claude <span style={{ color: "var(--muted)", fontWeight: 400 }}>(optional)</span></label>
          <textarea className="field area" id="subjNotes" maxLength={1000} placeholder={mode === "explore" ? "e.g. I'm a complete beginner. I want to read news in Spanish by summer. Use football examples." : "e.g. I'm in 11th grade and we use the Biologija 11 textbook. Keep answers short and add a memory trick for each term."} value={notes} onChange={(e) => setNotes(e.target.value)} />
          <p className="note">Claude follows these every time you use this {thing}.</p>
        </div>

        {err && <div className="msg bad" role="alert">{err}</div>}

        <div className="ptbar">
          {subject?.id && (
            <button type="button" className="linkbtn danger" style={{ marginRight: "auto" }} disabled={!!busy} onClick={remove}>
              {busy === "delete" ? "Deleting…" : delArmed ? `Tap again to delete ${subject.code}` : `Delete ${thing}`}
            </button>
          )}
          <button type="button" className="btn ghost" disabled={!!busy} onClick={onClose}>Cancel</button>
          <button type="button" className="btn" disabled={!!busy} onClick={save} title={problem || undefined}>
            {busy === "save" ? "Saving…" : subject ? "Save changes" : `Create ${thing}`}
          </button>
        </div>
        {subject?.id && <p className="note">Deleting removes the {thing} from Opti. Its homework and notes stay in Notion.</p>}
      </div>
    </div>
  );
}
