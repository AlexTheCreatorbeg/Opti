"use client";

import { useEffect, useRef, useState } from "react";
import { UiError, claudeErr, postJson } from "@/lib/client";
import { theoryPrompt } from "@/lib/prompts";
import { findSubject, type Subject } from "@/lib/subjects";
import type { NoteRow } from "@/lib/types";
import type { AddInput } from "./AddHomework";
import { Sheet } from "./CardSheets";
import Prose from "./Prose";

// Material from the Add material sheet ("Add to theory") becomes one theory note, checked
// before it is saved to Notion. Tests on the Revise tab are built from these notes.
export default function TheorySheet({ input, subjects, onSaved, onClose }: { input: AddInput; subjects: Subject[]; onSaved: (n: NoteRow) => void; onClose: () => void }) {
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [out, setOut] = useState<{ title: string; md: string } | null>(null);
  const ctl = useRef<AbortController | null>(null);
  const started = useRef(false);
  const s = findSubject(subjects, input.subject || "");

  async function write() {
    if (!s) return setErr("Pick a subject in Add material and try again.");
    setBusy(input.photos.length ? "Claude is reading your material and writing the theory…" : "Claude is writing the theory…");
    setErr("");
    ctl.current = new AbortController();
    try {
      const r = await fetch("/api/claude/json", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "theory", prompt: theoryPrompt(s, input.text, input.note, input.photos.length), images: input.photos.map((p) => ({ data: p.data, mediaType: p.mediaType })) }),
        signal: ctl.current.signal,
      });
      if (r.status === 401) location.replace("/login");
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new UiError(claudeErr(j.code));
      const md = String(j.data?.md || "").trim();
      if (!md) throw new UiError("Claude found no theory in this material. Add a clearer photo or more text.");
      setOut({ title: String(j.data?.title || "").replace(/\s+/g, " ").trim().slice(0, 120), md });
    } catch (e) {
      if ((e as Error).name !== "AbortError") setErr(e instanceof UiError ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy("");
    }
  }

  // Claude starts as soon as the sheet opens (once, even when React runs effects twice).
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => { await write(); })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function save() {
    if (!s || !out || !out.title.trim() || busy) return;
    setBusy("Saving to Notion…");
    setErr("");
    try {
      const j = await postJson("/api/notes", { subject: s.code, kind: "theory", title: out.title.trim(), taskId: null, md: out.md });
      onSaved(j.note as NoteRow);
    } catch (e) {
      setErr((e as Error).message || "Saving failed. Try again.");
      setBusy("");
    }
  }

  const close = () => { ctl.current?.abort(); onClose(); };

  return (
    <Sheet title={`New ${s?.code || ""} theory`.replace("  ", " ")} onClose={close} wide busy={busy.startsWith("Saving")}>
      <div className="fkform">
        {out && (
          <>
            <div>
              <label className="lbl" htmlFor="amTitle">Name of the theory</label>
              <input className="field" id="amTitle" maxLength={120} value={out.title} onChange={(e) => setOut({ ...out, title: e.target.value })} />
            </div>
            <div className="nbpreview"><Prose text={out.md} /></div>
          </>
        )}
        {busy && <div className="status"><span className="spin" aria-hidden="true" /><span>{busy}</span></div>}
        {err && <div className="msg bad" role="alert">{err}</div>}
        <div className="ptbar">
          <button className="btn ghost" type="button" disabled={busy.startsWith("Saving")} onClick={close}>Cancel</button>
          {!out && !busy && err && <button className="btn" type="button" onClick={write}>Try again</button>}
          {out && <button className="btn" type="button" disabled={!!busy || !out.title.trim()} onClick={save}>Save to Notion</button>}
        </div>
      </div>
    </Sheet>
  );
}
