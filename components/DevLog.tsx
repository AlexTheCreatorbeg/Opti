"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getJson, postJson } from "@/lib/client";
import { DEV_KINDS, DEV_KIND_INFO, DEV_STATUSES, type DevFields, type DevItem, type DevKind, type DevStatus } from "@/lib/devlog";
import { KEYS, lsGet, lsSet, newId } from "@/lib/storage";
import { dayKey, shortDate } from "@/lib/time";
import { useArmed } from "./useArmed";

// The Dev log: a thin line above the whole site (computers only) with Alan's notes
// for building Opti itself. It opens a side panel with the full list. Future features, ideas and fixes, each To do, Doing or Done.
// Kept in the "Dev log" database in OPTI, and in this browser until Notion answers.

const LOG_ICON = <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M6 3.5h9l3.5 3.5v13.5H6z" /><path d="M14.5 3.5V7.5h4" /><path d="M9 12h6.5M9 15.5h4" /><path d="M9 8.5h2.5" /></svg>;
const KIND_CLASS: Record<DevKind, string> = { Feature: "kfeat", Idea: "kidea", Fix: "kfix" };
const GROUPS: [DevStatus, string][] = [["Doing", "Doing now"], ["To do", "To do"], ["Done", "Done"]];
const isLocal = (id: string) => id.startsWith("l");

export default function DevLog({ notionOk }: { notionOk: boolean }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<DevItem[]>(() => lsGet<DevItem[]>(KEYS.devlog, []));
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);

  const commit = useCallback((f: (cur: DevItem[]) => DevItem[]) => setItems((cur) => {
    const next = f(cur);
    lsSet(KEYS.devlog, next);
    return next;
  }), []);

  // Read once when Opti opens (so the header count is right) and again each time the log opens.
  const load = useCallback(() => {
    if (!notionOk) return void Promise.resolve().then(() => setLoading(false));
    getJson("/api/devlog")
      .then((j) => { setErr(""); commit((cur) => [...cur.filter((x) => isLocal(x.id)), ...(j.items as DevItem[])]); })
      .catch((e) => setErr((e as Error).message))
      .finally(() => setLoading(false));
  }, [notionOk, commit]);
  useEffect(load, [load]);


  async function add(title: string, kind: DevKind) {
    const tmp: DevItem = { id: newId(), url: "", title, kind, status: "To do", note: "", done: null, created: Date.now() };
    commit((cur) => [tmp, ...cur]);
    if (!notionOk) return;
    try {
      const item = (await postJson("/api/devlog", { title, kind })).item as DevItem;
      commit((cur) => cur.map((x) => (x.id === tmp.id ? item : x)));
      setErr("");
    } catch (e) {
      setErr((e as Error).message + " It's kept in this browser for now.");
    }
  }

  async function change(id: string, x: DevFields) {
    const before = items.find((i) => i.id === id);
    if (!before) return;
    if (x.status) x = { ...x, done: x.status === "Done" ? before.done || dayKey(Date.now()) : null };
    commit((cur) => cur.map((i) => (i.id === id ? { ...i, ...x } : i)));
    if (isLocal(id) || !notionOk) return;
    try {
      const item = (await postJson("/api/devlog/" + id, x, "PATCH")).item as DevItem;
      commit((cur) => cur.map((i) => (i.id === id ? item : i)));
      setErr("");
    } catch (e) {
      commit((cur) => cur.map((i) => (i.id === id ? before : i)));
      setErr((e as Error).message);
    }
  }

  async function remove(id: string) {
    const before = items;
    commit((cur) => cur.filter((i) => i.id !== id));
    if (isLocal(id) || !notionOk) return;
    try {
      await postJson("/api/devlog/" + id, {}, "DELETE");
    } catch (e) {
      commit(() => before);
      setErr((e as Error).message);
    }
  }

  const doing = items.filter((x) => x.status === "Doing");
  const todo = items.filter((x) => x.status === "To do");
  const fixes = todo.filter((x) => x.kind === "Fix").length;

  return (
    <>
      <div className="devstrip devzone" role="region" aria-label="Dev log">
        <button type="button" className="devtag" aria-haspopup="dialog" aria-expanded={open} onClick={() => { setOpen(true); load(); }} title="Open the Dev log">
          {LOG_ICON}<span>DEV LOG</span>
        </button>
        <span className="devstat">
          <b>{doing.length}</b> doing <i>·</i> <b>{todo.length}</b> to do{fixes > 0 && <> <i>·</i> <b className="fixn">{fixes}</b> {fixes === 1 ? "fix" : "fixes"}</>}
        </span>
        <button type="button" className="devnow" onClick={() => { setOpen(true); load(); }} title={doing.map((x) => x.title).join("\n") || undefined}>
          {doing.length ? <><span className="devnowlab">Now:</span> {doing[0].title}{doing.length > 1 && <i> +{doing.length - 1}</i>}</>
            : todo.length ? <><span className="devnowlab">Next:</span> {todo[todo.length - 1].title}</>
            : <span className="devnowlab">{loading ? "Reading…" : "Nothing planned yet"}</span>}
        </button>
        <QuickAdd onAdd={add} />
      </div>
      {open && <Panel items={items} err={err} loading={loading} notionOk={notionOk} onAdd={add} onChange={change} onRemove={remove} onClose={() => setOpen(false)} />}
    </>
  );
}

// The line's own add box: type, pick a kind, Enter.
function QuickAdd({ onAdd }: { onAdd: (title: string, kind: DevKind) => void }) {
  const [text, setText] = useState("");
  const [kind, setKind] = useState<DevKind>("Feature");
  return (
    <form className="devquick" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { onAdd(text.trim(), kind); setText(""); } }}>
      <select value={kind} aria-label="Type" onChange={(e) => setKind(e.target.value as DevKind)}>
        {DEV_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
      </select>
      <input value={text} maxLength={300} placeholder="Note a feature, idea or fix… Enter" aria-label="New Dev log entry" onChange={(e) => setText(e.target.value)} />
    </form>
  );
}

function Panel(p: { items: DevItem[]; err: string; loading: boolean; notionOk: boolean; onAdd: (title: string, kind: DevKind) => void; onChange: (id: string, x: DevFields) => void; onRemove: (id: string) => void; onClose: () => void }) {
  const { onClose } = p;
  const [text, setText] = useState("");
  const [kind, setKind] = useState<DevKind>("Feature");
  const [filter, setFilter] = useState<DevKind | "all">("all");
  const [showDone, setShowDone] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { inputRef.current?.focus(); }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [onClose]);

  const shown = p.items.filter((x) => filter === "all" || x.kind === filter);
  const count = (k: DevKind) => p.items.filter((x) => x.kind === k && x.status !== "Done").length;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    p.onAdd(t, kind);
    setText("");
    inputRef.current?.focus();
  }

  return (
    <div className="overlay devover devzone" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="devlog" role="dialog" aria-modal="true" aria-labelledby="devTitle">
        <div className="outhead">
          <div>
            <h1 id="devTitle">Dev log</h1>
            <p className="note">Your notes for building Opti. Saved in Notion, under OPTI › Dev log.</p>
          </div>
          <button type="button" className="x" aria-label="Close" onClick={onClose}>×</button>
        </div>

        <form className="devadd" onSubmit={submit}>
          <input ref={inputRef} className="field" value={text} maxLength={300} placeholder={kind === "Fix" ? "What's broken?" : kind === "Idea" ? "An idea for Opti…" : "A feature to build…"} aria-label="New entry" onChange={(e) => setText(e.target.value)} />
          <div className="devaddrow">
            <div className="seg" role="group" aria-label="Type">
              {DEV_KINDS.map((k) => <button key={k} type="button" aria-pressed={kind === k} title={DEV_KIND_INFO[k]} onClick={() => setKind(k)}><i className={"devdot " + KIND_CLASS[k]} aria-hidden="true" />{k}</button>)}
            </div>
            <button type="submit" className="btn sm" disabled={!text.trim()}>Add</button>
          </div>
        </form>

        <div className="devfilters" role="group" aria-label="Show">
          <button type="button" className="fchip" aria-pressed={filter === "all"} onClick={() => setFilter("all")}>All</button>
          {DEV_KINDS.map((k) => (
            <button key={k} type="button" className="fchip" aria-pressed={filter === k} onClick={() => setFilter(k)}>
              <i className={"devdot " + KIND_CLASS[k]} aria-hidden="true" />{k === "Fix" ? "Fixes" : k + "s"}{count(k) > 0 && <small>{count(k)}</small>}
            </button>
          ))}
        </div>

        {!p.notionOk && <div className="msg warn">Notion isn&apos;t connected, so the Dev log stays in this browser only.</div>}
        {p.err && <div className="msg bad" role="alert">{p.err}</div>}

        <div className="devgroups">
          {p.loading && !p.items.length && <p className="note"><span className="spin" aria-hidden="true" /> Reading the Dev log…</p>}
          {!p.loading && !shown.length && <p className="note devempty">{p.items.length ? "Nothing here with this filter." : "Nothing yet. Write down the first feature, idea or fix above, and it'll be here every time you open Opti."}</p>}
          {GROUPS.map(([st, label]) => {
            const list = shown.filter((x) => x.status === st);
            if (!list.length) return null;
            const folded = st === "Done" && !showDone;
            return (
              <div key={st} className="devgroup">
                {st === "Done"
                  ? <button type="button" className="devgh linkish" aria-expanded={!folded} onClick={() => setShowDone((v) => !v)}>{label} <small>{list.length}</small><span aria-hidden="true">{folded ? "▸" : "▾"}</span></button>
                  : <h2 className="devgh">{label} <small>{list.length}</small></h2>}
                {!folded && (
                  <ul className="devlist">
                    {list.map((x) => (
                      <Row key={x.id} x={x} editing={editing === x.id} onEdit={(on) => setEditing(on ? x.id : null)} onChange={(f) => p.onChange(x.id, f)} onRemove={() => p.onRemove(x.id)} />
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

function Row({ x, editing, onEdit, onChange, onRemove }: { x: DevItem; editing: boolean; onEdit: (on: boolean) => void; onChange: (f: DevFields) => void; onRemove: () => void }) {
  const [title, setTitle] = useState(x.title);
  const [note, setNote] = useState(x.note);
  const [delArmed, armDel] = useArmed();
  const done = x.status === "Done";

  function save() {
    const f: DevFields = {};
    if (title.trim() && title.trim() !== x.title) f.title = title.trim();
    if (note.trim() !== x.note) f.note = note.trim();
    if (Object.keys(f).length) onChange(f);
    onEdit(false);
  }

  return (
    <li className={"devitem s" + DEV_STATUSES.indexOf(x.status) + (editing ? " on" : "")}>
      <div className="devrow">
        <button type="button" className="devcheck" role="checkbox" aria-checked={done} aria-label={done ? "Mark as not done" : "Mark as done"} onClick={() => onChange({ status: done ? "To do" : "Done" })}>
          {done && <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>}
        </button>
        <button type="button" className="devtext" aria-expanded={editing} onClick={() => { if (!editing) { setTitle(x.title); setNote(x.note); } onEdit(!editing); }}>
          <b>{x.title}</b>
          <span className="meta">
            <span className={"pill " + KIND_CLASS[x.kind]}>{x.kind}</span>
            {x.status === "Doing" && <span className="pill doing">Doing</span>}
            {x.note && !editing && <span className="devnote">{x.note}</span>}
            <span>{done && x.done ? "Done " + shortDate(Date.parse(x.done + "T12:00")) : shortDate(x.created)}</span>
          </span>
        </button>
        {!done && x.status !== "Doing" && <button type="button" className="linkbtn devstart" onClick={() => onChange({ status: "Doing" })}>Start</button>}
      </div>
      {editing && (
        <div className="devedit">
          <input className="field" value={title} maxLength={300} aria-label="Title" onChange={(e) => setTitle(e.target.value)} />
          <textarea className="field area" rows={3} value={note} maxLength={4000} placeholder="Details, steps, where it goes in Opti…" aria-label="Note" onChange={(e) => setNote(e.target.value)} />
          <div className="devaddrow">
            <div className="seg" role="group" aria-label="Type">
              {DEV_KINDS.map((k) => <button key={k} type="button" aria-pressed={x.kind === k} onClick={() => onChange({ kind: k })}>{k}</button>)}
            </div>
            <div className="seg" role="group" aria-label="Status">
              {DEV_STATUSES.map((s) => <button key={s} type="button" aria-pressed={x.status === s} onClick={() => onChange({ status: s })}>{s}</button>)}
            </div>
          </div>
          <div className="devbar">
            <button type="button" className={"linkbtn danger"} onClick={() => (delArmed ? onRemove() : armDel())}>{delArmed ? "Tap again to delete" : "Delete"}</button>
            {x.url && <a className="linkbtn" href={x.url} target="_blank" rel="noreferrer">Open in Notion</a>}
            <span className="grow" />
            <button type="button" className="btn ghost sm" onClick={() => onEdit(false)}>Cancel</button>
            <button type="button" className="btn sm" disabled={!title.trim()} onClick={save}>Save</button>
          </div>
        </div>
      )}
    </li>
  );
}
