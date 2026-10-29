"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getJson, postJson } from "@/lib/client";
import { DEV_KINDS, DEV_KIND_INFO, DEV_STATUSES, MAX_SHOTS, type DevFields, type DevItem, type DevKind, type DevShot, type DevStatus } from "@/lib/devlog";
import { readPhoto } from "@/lib/photos";
import { KEYS, lsGet, lsSet, newId } from "@/lib/storage";
import { dayKey, shortDate } from "@/lib/time";
import { useArmed } from "./useArmed";

// The Dev log: a thin line above the whole site (computers only) with Alan's notes
// for building Opti itself. It opens a side panel with the full list. Future features, ideas and fixes, each To do, Doing or Done.
// Kept in the "Dev log" database in OPTI, and in this browser until Notion answers.
// Entries can hold screenshots (dropped, picked or pasted), kept in the entry's Shots column in Notion.

const LOG_ICON = <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M6 3.5h9l3.5 3.5v13.5H6z" /><path d="M14.5 3.5V7.5h4" /><path d="M9 12h6.5M9 15.5h4" /><path d="M9 8.5h2.5" /></svg>;
const KIND_CLASS: Record<DevKind, string> = { Feature: "kfeat", Idea: "kidea", Fix: "kfix" };
const GROUPS: [DevStatus, string][] = [["Doing", "Doing now"], ["To do", "To do"], ["Done", "Done"]];
const isLocal = (id: string) => id.startsWith("l");
const CLIP_ICON = <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3.5" y="5" width="17" height="14" rx="2" /><circle cx="9" cy="10" r="1.6" /><path d="m20.5 15.5-4.5-4.5-8.5 8" /></svg>;

// A screenshot read in the browser, ready to send.
interface Pic { data: string; mediaType: string; name: string; preview: string; tag: string }
type Seed = { text: string; kind: DevKind; pics: Pic[] };

const RAW_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
// Small pictures go as they are (sharp text in screenshots); big ones are shrunk to a 2000 px JPEG.
async function readPic(f: File): Promise<Pic> {
  if (!f.type.startsWith("image/")) throw new Error("not_image");
  const name = f.name && f.name !== "image.png" ? f.name : "screenshot";
  if (RAW_TYPES.includes(f.type) && f.size < 2.5 * 1024 * 1024) {
    const url = await new Promise<string>((ok, bad) => {
      const r = new FileReader();
      r.onload = () => ok(r.result as string);
      r.onerror = () => bad(new Error("unreadable"));
      r.readAsDataURL(f);
    });
    return { data: url.slice(url.indexOf(",") + 1), mediaType: f.type, name, preview: url, tag: newId() };
  }
  const p = await readPhoto(f);
  return { ...p, name, tag: newId() };
}

// The picture files in a drop or a paste (none when it's only text).
const picFiles = (list: FileList | DataTransferItemList | null | undefined): File[] => {
  if (!list) return [];
  const out: File[] = [];
  for (const it of Array.from(list as ArrayLike<File | DataTransferItem>)) {
    const f = it instanceof File ? it : it.kind === "file" ? it.getAsFile() : null;
    if (f && f.type.startsWith("image/")) out.push(f);
  }
  return out;
};
const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes("Files");

// Shots still uploading live only in this page; the browser's copy keeps the real ones.
const forStore = (list: DevItem[]) => list.map((x) => ({ ...x, shots: (x.shots || []).filter((s) => !s.up) }));

export default function DevLog({ notionOk }: { notionOk: boolean }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<DevItem[]>(() => forStore(lsGet<DevItem[]>(KEYS.devlog, [])));
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);
  const [seed, setSeed] = useState<Seed | null>(null);
  const chains = useRef<Record<string, Promise<void>>>({});

  const commit = useCallback((f: (cur: DevItem[]) => DevItem[]) => setItems((cur) => {
    const next = f(cur);
    lsSet(KEYS.devlog, forStore(next));
    return next;
  }), []);

  // Read once when Opti opens (so the header count is right) and again each time the log opens.
  const load = useCallback(() => {
    if (!notionOk) return void Promise.resolve().then(() => setLoading(false));
    getJson("/api/devlog")
      .then((j) => {
        setErr("");
        commit((cur) => [...cur.filter((x) => isLocal(x.id)), ...(j.items as DevItem[]).map((x) => {
          const up = cur.find((c) => c.id === x.id)?.shots?.filter((s) => s.up) || [];
          return up.length ? { ...x, shots: [...x.shots, ...up] } : x;
        })]);
      })
      .catch((e) => setErr((e as Error).message))
      .finally(() => setLoading(false));
  }, [notionOk, commit]);
  useEffect(load, [load]);


  const preview = (p: Pic): DevShot => ({ name: p.name, url: p.preview, up: p.tag });

  // Sends screenshots to an entry one after another (each one changes the same Shots list).
  function sendShots(id: string, pics: Pic[]) {
    for (const pic of pics) {
      chains.current[id] = (chains.current[id] || Promise.resolve()).then(async () => {
        try {
          const item = (await postJson(`/api/devlog/${id}/shots`, { data: pic.data, mediaType: pic.mediaType, name: pic.name })).item as DevItem;
          commit((cur) => cur.map((i) => (i.id === id ? { ...item, shots: [...item.shots, ...i.shots.filter((s) => s.up && s.up !== pic.tag)] } : i)));
        } catch (e) {
          commit((cur) => cur.map((i) => (i.id === id ? { ...i, shots: i.shots.filter((s) => s.up !== pic.tag) } : i)));
          setErr((e as Error).message);
        }
      });
    }
  }

  function addShots(id: string, pics: Pic[]) {
    const item = items.find((i) => i.id === id);
    if (!item || !pics.length || !notionOk || isLocal(id)) return;
    const room = MAX_SHOTS - item.shots.length;
    if (room < pics.length) setErr(`An entry holds at most ${MAX_SHOTS} screenshots.`);
    pics = pics.slice(0, Math.max(0, room));
    commit((cur) => cur.map((i) => (i.id === id ? { ...i, shots: [...i.shots, ...pics.map(preview)] } : i)));
    sendShots(id, pics);
  }

  async function removeShot(id: string, index: number) {
    const before = items.find((i) => i.id === id);
    const shot = before?.shots[index];
    if (!before || !shot || shot.up) return;
    commit((cur) => cur.map((i) => (i.id === id ? { ...i, shots: i.shots.filter((_, n) => n !== index) } : i)));
    try {
      const item = (await postJson(`/api/devlog/${id}/shots`, { index, name: shot.name }, "DELETE")).item as DevItem;
      commit((cur) => cur.map((i) => (i.id === id ? item : i)));
      setErr("");
    } catch (e) {
      commit((cur) => cur.map((i) => (i.id === id ? before : i)));
      setErr((e as Error).message);
    }
  }

  async function add(title: string, kind: DevKind, pics: Pic[] = []) {
    if (!notionOk) pics = [];
    pics = pics.slice(0, MAX_SHOTS);
    const tmp: DevItem = { id: newId(), url: "", title, kind, status: "To do", note: "", done: null, shots: pics.map(preview), created: Date.now() };
    commit((cur) => [tmp, ...cur]);
    if (!notionOk) return;
    try {
      const item = (await postJson("/api/devlog", { title, kind })).item as DevItem;
      commit((cur) => cur.map((x) => (x.id === tmp.id ? { ...item, shots: x.shots } : x)));
      setErr("");
      sendShots(item.id, pics);
    } catch (e) {
      commit((cur) => cur.map((x) => (x.id === tmp.id ? { ...x, shots: [] } : x)));
      setErr((e as Error).message + " It's kept in this browser for now" + (pics.length ? ", without its screenshots." : "."));
    }
  }

  // Pictures dropped on the line or pasted into its box open the log with a new entry started.
  async function seedWith(files: File[], text: string, kind: DevKind) {
    const pics = await readPics(files, setErr);
    setSeed({ text, kind, pics });
    setOpen(true);
    load();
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
      <div className="devstrip devzone" role="region" aria-label="Dev log"
        onDragOver={(e) => { if (notionOk && hasFiles(e)) e.preventDefault(); }}
        onDrop={(e) => { const f = picFiles(e.dataTransfer.files); if (notionOk && f.length) { e.preventDefault(); seedWith(f, "", "Fix"); } }}>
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
        <QuickAdd onAdd={add} onPics={notionOk ? seedWith : undefined} />
      </div>
      {open && <Panel items={items} err={err} setErr={setErr} loading={loading} notionOk={notionOk} seed={seed} onAdd={add} onChange={change} onRemove={remove} onShots={addShots} onRemoveShot={removeShot} onClose={() => { setOpen(false); setSeed(null); }} />}
    </>
  );
}

// Reads pictures, telling why one couldn't be read.
async function readPics(files: File[], setErr: (s: string) => void): Promise<Pic[]> {
  const out = await Promise.all(files.slice(0, MAX_SHOTS).map((f) => readPic(f).catch(() => null)));
  if (out.some((p) => !p)) setErr("Couldn't open one of the pictures. Try a PNG or JPG.");
  return out.filter((p): p is Pic => !!p);
}

// The line's own add box: type, pick a kind, Enter. A pasted screenshot opens the log with it.
function QuickAdd({ onAdd, onPics }: { onAdd: (title: string, kind: DevKind) => void; onPics?: (files: File[], text: string, kind: DevKind) => void }) {
  const [text, setText] = useState("");
  const [kind, setKind] = useState<DevKind>("Feature");
  function paste(e: React.ClipboardEvent) {
    const f = picFiles(e.clipboardData.items);
    if (!onPics || !f.length) return;
    e.preventDefault();
    onPics(f, text.trim(), kind === "Feature" ? "Fix" : kind);
    setText("");
  }
  return (
    <form className="devquick" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { onAdd(text.trim(), kind); setText(""); } }}>
      <select value={kind} aria-label="Type" onChange={(e) => setKind(e.target.value as DevKind)}>
        {DEV_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
      </select>
      <input value={text} maxLength={300} placeholder={onPics ? "Note a feature, idea or fix… or paste a screenshot" : "Note a feature, idea or fix… Enter"} aria-label="New Dev log entry" onPaste={paste} onChange={(e) => setText(e.target.value)} />
    </form>
  );
}

function Panel(p: { items: DevItem[]; err: string; setErr: (s: string) => void; loading: boolean; notionOk: boolean; seed: Seed | null; onAdd: (title: string, kind: DevKind, pics: Pic[]) => void; onChange: (id: string, x: DevFields) => void; onRemove: (id: string) => void; onShots: (id: string, pics: Pic[]) => void; onRemoveShot: (id: string, index: number) => void; onClose: () => void }) {
  const { onClose, setErr } = p;
  const [text, setText] = useState(p.seed?.text || "");
  const [kind, setKind] = useState<DevKind>(p.seed?.kind || "Feature");
  const [pics, setPics] = useState<Pic[]>(p.seed?.pics || []);
  const [over, setOver] = useState(false);
  const [filter, setFilter] = useState<DevKind | "all">("all");
  const [showDone, setShowDone] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [view, setView] = useState<{ shots: DevShot[]; i: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const canShot = p.notionOk;

  useEffect(() => { inputRef.current?.focus(); }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !view) onClose(); };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [onClose, view]);

  async function addPics(files: File[]) {
    const got = await readPics(files, setErr);
    setPics((cur) => [...cur, ...got].slice(0, MAX_SHOTS));
  }

  // A pasted screenshot goes to the entry being edited, or else to the new entry.
  async function paste(e: React.ClipboardEvent) {
    const f = picFiles(e.clipboardData.items);
    if (!canShot || !f.length) return;
    e.preventDefault();
    const row = editing && !isLocal(editing) ? editing : null;
    if (row) p.onShots(row, await readPics(f, setErr));
    else addPics(f);
  }

  const shown = p.items.filter((x) => filter === "all" || x.kind === filter);
  const count = (k: DevKind) => p.items.filter((x) => x.kind === k && x.status !== "Done").length;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    p.onAdd(t, kind, pics);
    setText("");
    setPics([]);
    inputRef.current?.focus();
  }

  return (
    <div className="overlay devover devzone" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      onDragOver={(e) => { if (hasFiles(e)) { e.preventDefault(); if (canShot) e.dataTransfer.dropEffect = "copy"; } }}
      onDrop={(e) => { if (!hasFiles(e)) return; e.preventDefault(); setOver(false); if (canShot) addPics(picFiles(e.dataTransfer.files)); }}>
      <section className="devlog" role="dialog" aria-modal="true" aria-labelledby="devTitle" onPaste={paste}>
        <div className="outhead">
          <div>
            <h1 id="devTitle">Dev log</h1>
            <p className="note">Your notes for building Opti. Saved in Notion, under OPTI › Dev log.</p>
          </div>
          <button type="button" className="x" aria-label="Close" onClick={onClose}>×</button>
        </div>

        <form className={"devadd" + (over ? " over" : "")} onSubmit={submit}
          onDragEnter={(e) => { if (canShot && hasFiles(e)) setOver(true); }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }}>
          <input ref={inputRef} className="field" value={text} maxLength={300} placeholder={kind === "Fix" ? "What's broken?" : kind === "Idea" ? "An idea for Opti…" : "A feature to build…"} aria-label="New entry" onChange={(e) => setText(e.target.value)} />
          {pics.length > 0 && (
            <ul className="devshots">
              {pics.map((x, i) => (
                <li key={x.tag}>
                  <button type="button" className="devshot" aria-label={"See " + x.name} onClick={() => setView({ shots: pics.map((q) => ({ name: q.name, url: q.preview })), i })}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={x.preview} alt="" />
                  </button>
                  <button type="button" className="devshotx" aria-label={"Remove " + x.name} onClick={() => setPics((cur) => cur.filter((_, n) => n !== i))}>×</button>
                </li>
              ))}
            </ul>
          )}
          {over && <div className="devdrop" aria-hidden="true">{CLIP_ICON} Drop to add the screenshot</div>}
          <div className="devaddrow">
            <div className="seg" role="group" aria-label="Type">
              {DEV_KINDS.map((k) => <button key={k} type="button" aria-pressed={kind === k} title={DEV_KIND_INFO[k]} onClick={() => setKind(k)}><i className={"devdot " + KIND_CLASS[k]} aria-hidden="true" />{k}</button>)}
            </div>
            <span className="devaddgo">
              {canShot && (
                <>
                  <button type="button" className="btn ghost sm devclip" title="Add screenshots: pick files, drop them here, or paste with Ctrl+V" aria-label="Add screenshots" disabled={pics.length >= MAX_SHOTS} onClick={() => fileRef.current?.click()}>{CLIP_ICON}{pics.length > 0 && <span>{pics.length}</span>}</button>
                  <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { addPics(picFiles(e.target.files)); e.target.value = ""; }} />
                </>
              )}
              <button type="submit" className="btn sm" disabled={!text.trim()}>Add</button>
            </span>
          </div>
          {canShot && !pics.length && !over && <p className="devhint">Drop, pick or paste (Ctrl+V) screenshots of bugs or screens to fix.</p>}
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
                      <Row key={x.id} x={x} editing={editing === x.id} canShot={canShot && !isLocal(x.id)} setErr={setErr} onEdit={(on) => setEditing(on ? x.id : null)} onChange={(f) => p.onChange(x.id, f)} onRemove={() => p.onRemove(x.id)}
                        onShots={(pics) => p.onShots(x.id, pics)} onRemoveShot={(i) => p.onRemoveShot(x.id, i)} onView={(i) => setView({ shots: x.shots, i })} />
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      </section>
      {view && <Lightbox shots={view.shots} start={view.i} onClose={() => setView(null)} />}
    </div>
  );
}

function Row({ x, editing, canShot, setErr, onEdit, onChange, onRemove, onShots, onRemoveShot, onView }: { x: DevItem; editing: boolean; canShot: boolean; setErr: (s: string) => void; onEdit: (on: boolean) => void; onChange: (f: DevFields) => void; onRemove: () => void; onShots: (pics: Pic[]) => void; onRemoveShot: (i: number) => void; onView: (i: number) => void }) {
  const [title, setTitle] = useState(x.title);
  const [note, setNote] = useState(x.note);
  const [delArmed, armDel] = useArmed();
  const [over, setOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const done = x.status === "Done";
  const shots = x.shots || [];
  const full = shots.length >= MAX_SHOTS;

  async function take(files: File[]) {
    if (files.length) onShots(await readPics(files, setErr));
  }

  function save() {
    const f: DevFields = {};
    if (title.trim() && title.trim() !== x.title) f.title = title.trim();
    if (note.trim() !== x.note) f.note = note.trim();
    if (Object.keys(f).length) onChange(f);
    onEdit(false);
  }

  return (
    <li className={"devitem s" + DEV_STATUSES.indexOf(x.status) + (editing ? " on" : "") + (over ? " over" : "")}
      onDragEnter={(e) => { if (canShot && hasFiles(e)) setOver(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }}
      onDrop={(e) => { if (!canShot || !hasFiles(e)) return; e.preventDefault(); e.stopPropagation(); setOver(false); take(picFiles(e.dataTransfer.files)); }}>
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
      {(shots.length > 0 || over) && (
        <div className="devrowshots">
          {shots.length > 0 && (
            <ul className="devshots">
              {shots.map((s, i) => (
                <li key={s.up || i + s.url} className={s.up ? "up" : undefined}>
                  <button type="button" className="devshot" aria-label={"See " + s.name} onClick={() => onView(i)}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={s.url} alt="" loading="lazy" />
                  </button>
                  {s.up && <span className="spin" aria-label="Uploading" />}
                  {editing && !s.up && <button type="button" className="devshotx" aria-label={"Remove " + s.name} onClick={() => onRemoveShot(i)}>×</button>}
                </li>
              ))}
            </ul>
          )}
          {over && <div className="devdrop" aria-hidden="true">{CLIP_ICON} {full ? `Full: at most ${MAX_SHOTS} screenshots` : "Drop to add to this entry"}</div>}
        </div>
      )}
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
            {canShot && (
              <>
                <button type="button" className="linkbtn devclip" disabled={full} title="Add screenshots: pick files, drop them on this entry, or paste with Ctrl+V" onClick={() => fileRef.current?.click()}>{CLIP_ICON}Add screenshot</button>
                <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { take(picFiles(e.target.files)); e.target.value = ""; }} />
              </>
            )}
            <span className="grow" />
            <button type="button" className="btn ghost sm" onClick={() => onEdit(false)}>Cancel</button>
            <button type="button" className="btn sm" disabled={!title.trim()} onClick={save}>Save</button>
          </div>
        </div>
      )}
    </li>
  );
}

// A screenshot at full size, with arrows when there are more. Esc or a click outside closes it.
function Lightbox({ shots, start, onClose }: { shots: DevShot[]; start: number; onClose: () => void }) {
  const [i, setI] = useState(start);
  const n = shots.length;
  const shot = shots[Math.min(i, n - 1)];
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") setI((v) => (v + 1) % n);
      else if (e.key === "ArrowLeft") setI((v) => (v - 1 + n) % n);
    };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [onClose, n]);
  if (!shot) return null;
  return (
    <div className="devbox" role="dialog" aria-modal="true" aria-label={shot.name} onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) onClose(); }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={shot.url} alt={shot.name} />
      <div className="devboxbar">
        {n > 1 && <button type="button" aria-label="Previous" onClick={() => setI((v) => (v - 1 + n) % n)}>‹</button>}
        <span>{n > 1 ? `${i + 1} / ${n}` : shot.name}</span>
        {n > 1 && <button type="button" aria-label="Next" onClick={() => setI((v) => (v + 1) % n)}>›</button>}
        {!shot.url.startsWith("data:") && <a href={shot.url} target="_blank" rel="noreferrer">Open</a>}
        <button type="button" aria-label="Close" onClick={onClose}>×</button>
      </div>
    </div>
  );
}
