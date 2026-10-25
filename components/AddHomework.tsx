"use client";

import { useEffect, useRef, useState } from "react";
import { photoError, readPhoto } from "@/lib/photos";
import type { MaterialKind } from "@/lib/prompts";
import { subjectColor, type Subject, type SubjectCode } from "@/lib/subjects";
import type { Photo } from "@/lib/types";

const MAX_PHOTOS = 6;
const MAX_TEXT = 30000;

const KINDS: [MaterialKind, string, string][] = [
  ["homework", "Homework", "e.g. 24. Simplify the expression…"],
  ["material", "Material", "Paste the theory from a study book page, your class notes or any text…"],
];

export interface AddInput {
  photos: Photo[];
  text: string;
  kind: MaterialKind;
  note: string; // what to focus on, e.g. "only 24"
  act: "solve" | "conspect" | "cards" | "theory"; // theory: written into the Notebook
  subject: SubjectCode | null; // null: Claude works out the subject
}

// The side button's sheet: drop, paste or choose photos (or paste text) of any
// homework (Solve, Conspect or Flashcards it) or study material (Conspect it, or Add to theory:
// its theory goes into the Notebook). Opened from the Notebook (theory), Material comes first.
export default function AddHomework({ subjects, shot = [], theory = false, onSubmit, onClose }: { subjects: Subject[]; shot?: File[]; theory?: boolean; onSubmit: (input: AddInput) => void; onClose: () => void }) {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [text, setText] = useState("");
  const [kind, setKind] = useState<MaterialKind>(theory ? "material" : "homework");
  const [note, setNote] = useState("");
  const [subject, setSubject] = useState<SubjectCode | "">("");
  const [err, setErr] = useState("");
  const [drag, setDrag] = useState(false);
  const [reading, setReading] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const pickRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const [phone] = useState(() => matchMedia("(pointer: coarse)").matches);
  const left = MAX_PHOTOS - photos.length;

  const addText = (t: string) => setText((cur) => ((cur ? cur + "\n\n" : "") + t.trim()).slice(0, MAX_TEXT));

  async function take(files: File[], dropped = "") {
    setErr("");
    const imgs = files.filter((f) => f.type.startsWith("image/"));
    const txts = files.filter((f) => f.type.startsWith("text/") || /\.(txt|md)$/i.test(f.name));
    if (!files.length && dropped.trim()) addText(dropped);
    for (const f of txts) addText(await f.text());
    if (files.length && !imgs.length && !txts.length) setErr("Opti reads photos and .txt files. For a PDF or Word file, copy the text and paste it below.");
    if (imgs.length > left) setErr(`Up to ${MAX_PHOTOS} photos at once. Only the first ${Math.max(0, left)} were added.`);
    const use = imgs.slice(0, Math.max(0, left));
    if (!use.length) return;
    setReading((n) => n + use.length);
    const out: Photo[] = [];
    for (const f of use) {
      try { out.push(await readPhoto(f)); } catch (e) { setErr(photoError(e)); }
    }
    setReading((n) => n - use.length);
    if (out.length) setPhotos((p) => p.concat(out).slice(0, MAX_PHOTOS));
  }

  // The page-wide listeners below call the latest `take`, which sees the current photo count.
  const takeRef = useRef(take);
  useEffect(() => { takeRef.current = take; });

  // The photo taken with the camera as the sheet opened (phones); added once.
  const tookRef = useRef<File[] | null>(null);
  useEffect(() => {
    if (shot.length && tookRef.current !== shot) { tookRef.current = shot; takeRef.current(shot); }
  }, [shot]);

  useEffect(() => { boxRef.current?.querySelector<HTMLElement>(".dropzone button")?.focus(); }, []);

  // Escape closes; Ctrl+V anywhere in the sheet pastes photos, and text when the box isn't focused.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files || []);
      const t = e.clipboardData?.getData("text/plain") || "";
      if (files.length) { e.preventDefault(); takeRef.current(files); }
      else if (t && document.activeElement !== textRef.current) { e.preventDefault(); takeRef.current([], t); }
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("paste", onPaste);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("paste", onPaste); };
  }, [onClose]);

  const ready = (photos.length > 0 || text.trim().length > 0) && !reading;
  const go = (act: AddInput["act"]) => onSubmit({ photos, text: text.trim(), kind, note: note.trim(), act, subject: subject || null });

  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        className="sheet big"
        role="dialog"
        aria-modal="true"
        aria-labelledby="addTitle"
        ref={boxRef}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false); }}
        onDrop={(e) => { e.preventDefault(); setDrag(false); take(Array.from(e.dataTransfer.files || []), e.dataTransfer.getData("text/plain")); }}
      >
        <div className="outhead">
          <h1 id="addTitle">Add material</h1>
          <button type="button" className="x" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <p className="note">{kind === "material" ? "Attach study material: a study book page, your class notes or any text. Claude writes a conspect of it, or adds its theory to your Notebook, named by its topic." : "Give Opti your homework. Claude solves it, writes a conspect or makes flashcards."}</p>

        <div className="seg" role="group" aria-label="What is it?" style={{ alignSelf: "flex-start" }}>
          {KINDS.map(([k, label]) => (
            <button type="button" key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{label}</button>
          ))}
        </div>

        <input ref={pickRef} type="file" accept="image/*" multiple hidden onChange={(e) => { take(Array.from(e.target.files || [])); e.target.value = ""; }} />
        <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { take(Array.from(e.target.files || [])); e.target.value = ""; }} />
        <div className={"dropzone" + (drag ? " on" : "")}>
          <svg viewBox="0 0 24 24" width="40" height="40" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
          {!phone && <b>{drag ? "Drop it here" : "Drag and drop photos here"}</b>}
          {!phone && <span className="note">or paste a screenshot with Ctrl+V</span>}
          {phone && <button className="btn" type="button" disabled={left <= 0} onClick={() => camRef.current?.click()}>{photos.length ? "Take another photo" : "Take photo"}</button>}
          <button className={"btn" + (phone ? " ghost" : "")} type="button" disabled={left <= 0} onClick={() => pickRef.current?.click()}>{phone ? "Choose from gallery" : "Choose photos"}</button>
          <span className="note">Up to {MAX_PHOTOS} photos · JPG, PNG or phone photos</span>
        </div>

        {(photos.length > 0 || reading > 0) && (
          <ul className="thumbs" aria-label="Photos to read">
            {photos.map((p, i) => (
              <li key={i}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.preview} alt={`Photo ${i + 1}`} />
                <button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => setPhotos((list) => list.filter((_, k) => k !== i))}>×</button>
              </li>
            ))}
            {reading > 0 && <li className="loading" aria-label="Opening photo"><span className="spin" aria-hidden="true" /></li>}
          </ul>
        )}

        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <label className="lbl" htmlFor="addText">Or paste the text <span style={{ color: "var(--muted)", fontWeight: 400 }}>(optional)</span></label>
          <textarea ref={textRef} className="field area" id="addText" placeholder={KINDS.find((x) => x[0] === kind)![2]} value={text} maxLength={MAX_TEXT} onChange={(e) => setText(e.target.value)} />
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <label className="lbl" htmlFor="addNote">Anything to focus on? <span style={{ color: "var(--muted)", fontWeight: 400 }}>(optional)</span></label>
          <input className="field" id="addNote" placeholder={kind === "material" ? "e.g. only the part about photosynthesis" : "e.g. only exercise 24"} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
        </div>

        <div className="ptsubj">
          <label className="lbl" htmlFor="addSubject">Subject</label>
          <select className="field" id="addSubject" value={subject} onChange={(e) => setSubject(e.target.value as SubjectCode | "")}>
            <option value="">Work it out for me</option>
            {subjects.map((s) => <option key={s.code} value={s.code}>{s.code} · {s.name}</option>)}
          </select>
          {subject && <span className="swatch" style={{ background: subjectColor(subjects, subject) }} />}
        </div>

        {kind === "homework" && <p className="note">Solve finds the exercises first, so you tick the ones you were set and they go to Notion.</p>}
        {err && <div className="msg bad" role="alert">{err}</div>}

        <div className="ptbar">
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          {reading > 0 && <span className="note">Opening photos…</span>}
          {kind === "material" ? (
            <>
              <button type="button" className="btn ghost" disabled={!ready} onClick={() => go("conspect")}>Conspect</button>
              <button type="button" className="btn" disabled={!ready} onClick={() => go("theory")}>Add to theory</button>
            </>
          ) : (
            <>
              <button type="button" className="btn ghost" disabled={!ready} onClick={() => go("conspect")}>Conspect</button>
              <button type="button" className="btn ghost" disabled={!ready} onClick={() => go("cards")}>Flashcards</button>
              <button type="button" className="btn" disabled={!ready} onClick={() => go("solve")}>Solve</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
