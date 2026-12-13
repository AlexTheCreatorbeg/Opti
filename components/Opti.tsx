"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CLAUDE_COPY, UiError, claudeErr, getJson } from "@/lib/client";
import { photoError, readPhoto } from "@/lib/photos";
import { materialLine, mathDiagramPrompt, photoLine, solveMapPrompt, stepWorkPrompt } from "@/lib/prompts";
import { cleanMap, cleanSlots, mapsToMd, type MapSlot } from "@/lib/solveMap";
import { cleanWork } from "@/lib/stepWork";
import { cleanDiagram } from "@/lib/mathDiagram";
import { KEYS, lsGet, lsSet, newId } from "@/lib/storage";
import { subjectByCode, type Subject } from "@/lib/subjects";
import { clock, dayKey } from "@/lib/time";
import { elapsed, type Active, type Photo, type SavedResult, type Session, type TaskRow, type TaskStatus, type FoundExercise } from "@/lib/types";
import AddHomework, { type AddInput } from "./AddHomework";
import BottomBar from "./BottomBar";
import PhotoTasks, { type PhotoPick } from "./PhotoTasks";
import PinnedExercise, { fitPin, newPin, type Pin } from "./PinnedExercise";
import SolveMap from "./SolveMap";
import { useArmed } from "./useArmed";
import Logo from "./Logo";

// Opti is one feature: Solve. It solves maths homework (from Notion or a photo) as a
// Solve Map, with the tutor chat, calculator and check questions inside the map.

// How hard Claude thinks: the last choice on this device (from the old Settings), else Fast.
function loadSpeed() {
  const v = lsGet<string>(KEYS.speed, "fast");
  return v === "fastest" || v === "thorough" ? v : "fast";
}

// Maths, in black.
const MATHS: Subject = { ...subjectByCode("MTH")!, color: "#111111" };
const CODE = MATHS.code;
const TUTOR = { subject: MATHS.name, lang: MATHS.lang } as const;

const SETUP_MSG = "Opti needs its keys. Add ANTHROPIC_API_KEY and NOTION_TOKEN to .env.local (see .env.example), then restart the dev server.";

interface Result {
  title: string;
  task: string; // the task's label, e.g. for the pinned exercise
  text: string;
  err: string;
  tnote: string;
  status: string;
  maps: MapSlot[]; // a Solve Map per exercise
}

// The line under a finished Solve Map, before it is opened.
function mapNote(maps: MapSlot[], busy: boolean) {
  const done = maps.filter((x) => x.map);
  if (busy) return maps.length > 1 ? `Building ${maps.length} solve maps (${done.length} ready)…` : "Building the solve map…";
  if (!done.length) return "No map this time.";
  if (done.length > 1) return `Your ${done.length} solve maps are ready, one per exercise.`;
  const m = done[0].map!;
  return `Your solve map is ready: one method in ${m.steps.length} ${m.steps.length === 1 ? "step" : "steps"}${m.cases.length ? `, ${m.cases.length} special ${m.cases.length === 1 ? "case" : "cases"}` : ""}, ${m.parts.length} ${m.parts.length === 1 ? "part" : "parts"}.`;
}

// Only maths Solve Maps are shown again; older saves of other kinds are left alone.
const isMap = (r: SavedResult | null | undefined): r is SavedResult => !!r && r.act === "solve" && r.subject === CODE && !!r.map;
const fromSaved = (r: SavedResult): Result => ({
  title: r.title || "Solve",
  task: r.task || "",
  text: r.text || "",
  err: "",
  tnote: "",
  status: "",
  maps: cleanSlots(r.map!, r.task || ""),
});

// The toolbar's Tasks list: the Solves made lately, newest first, kept on this device.
const HISTORY_MAX = 12;
const sameSolve = (a: SavedResult, b: SavedResult) => a.subject === b.subject && a.task === b.task && a.title === b.title;
function loadHistory(saved: SavedResult | null): SavedResult[] {
  const h = lsGet<SavedResult[]>(KEYS.history, []);
  const list = Array.isArray(h) ? h.filter(isMap) : [];
  if (isMap(saved) && !list.some((r) => sameSolve(r, saved))) list.unshift(saved);
  return list.sort((a, b) => b.at - a.at).slice(0, HISTORY_MAX);
}
// Saves the list, dropping the oldest Solves while the browser's storage is full.
function storeHistory(list: SavedResult[]) {
  const l = list.slice();
  while (!lsSet(KEYS.history, l) && l.length > 1) l.pop();
}

interface Scan { busy: boolean; text: string; bad: boolean }

const smooth = (): ScrollBehavior => (typeof window !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");
const scrollTo = (el: HTMLElement | null, block: ScrollLogicalPosition) => requestAnimationFrame(() => el?.scrollIntoView({ behavior: smooth(), block }));

// How many tasks can be ticked for one run, so the answer and the Notion read stay a sensible size.
const MAX_TICK = 6;

// The task Opti works on when none is picked: the newest unfinished homework, else the
// newest homework, else the newest extra practice.
function defaultTask(list: TaskRow[]): TaskRow | null {
  const hw = list.filter((t) => t.assigned);
  const open = hw.filter((t) => t.status !== "Done");
  return open[open.length - 1] || hw[hw.length - 1] || list[list.length - 1] || null;
}

// Reads this device's saved state once. Opti renders only in the browser
// (see OptiClient.tsx), so storage is available on the first render.
function loadInitial() {
  const active = lsGet<Active | null>(KEYS.active, null);
  const saved = lsGet<SavedResult | null>(KEYS.result, null);
  return {
    sessions: lsGet<Session[]>(KEYS.sessions, []),
    pin: (() => { const p = lsGet<Pin | null>(KEYS.pinned, null); return p && p.md ? fitPin(p) : null; })(),
    active: active && active.subject === CODE ? active : null,
    saved,
    res: active && isMap(saved) ? fromSaved(saved) : null,
  };
}

export default function Opti() {
  const [init] = useState(loadInitial);
  const [svc, setSvc] = useState<{ claude: boolean; notion: boolean } | null>(null);
  const [tasks, setTasks] = useState<TaskRow[] | null>(null);
  const [tasksErr, setTasksErr] = useState("");
  const [taskSel, setTaskSel] = useState<string[]>([]); // ticked task ids; none = the latest unfinished
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [photoErr, setPhotoErr] = useState("");
  const [scan, setScan] = useState<Scan | null>(null);
  const [found, setFound] = useState<(PhotoPick & { images: Photo[] }) | null>(null);
  const [pickSaving, setPickSaving] = useState(false);
  const [pickErr, setPickErr] = useState("");
  const [res, setRes] = useState<Result | null>(init.res);
  const [busy, setBusy] = useState(false);
  const [copyLbl, setCopyLbl] = useState("Copy");
  const [pin, setPin] = useState<Pin | null>(init.pin); // exercise pinned on screen
  const [runNo, setRunNo] = useState(0); // a new answer starts the Solve Map fresh
  const [wsOpen, setWsOpen] = useState(false); // the Solve Map
  const [speed] = useState(loadSpeed);
  const closeWs = useCallback(() => setWsOpen(false), []);

  const [, setSessions] = useState<Session[]>(init.sessions);
  const [active, setActiveState] = useState<Active | null>(init.active);
  const [, setTick] = useState(0);
  const [discardArmed, armDiscard] = useArmed();

  const activeRef = useRef<Active | null>(init.active);
  const savedRef = useRef<SavedResult | null>(init.saved);
  const [history, setHistory] = useState<SavedResult[]>(() => loadHistory(init.saved));
  const ctlRef = useRef<AbortController | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const attachRef = useRef<HTMLInputElement>(null);
  const scanRef = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(false); // the Add homework sheet
  const closeAdd = useCallback(() => setAdding(false), []);
  // On a phone, Add homework opens the camera straight away; the shot lands in the sheet.
  const camRef = useRef<HTMLInputElement>(null);
  const [shot, setShot] = useState<File[]>([]);
  const openAdd = () => {
    setShot([]);
    setAdding(true);
    if (matchMedia("(pointer: coarse)").matches) camRef.current?.click();
  };

  // ---------- storage ----------
  const setActive = useCallback((a: Active | null) => {
    activeRef.current = a;
    setActiveState(a);
    lsSet(KEYS.active, a);
  }, []);
  const movePin = useCallback((p: Pin, save: boolean) => { setPin(p); if (save) lsSet(KEYS.pinned, p); }, []);
  const unpin = useCallback(() => { setPin(null); lsSet(KEYS.pinned, null); }, []);

  // ---------- Notion ----------
  const loadTasks = useCallback(async () => {
    try {
      const j = await getJson("/api/tasks");
      const list = (j.tasks as TaskRow[]).filter((t) => t.subject === CODE);
      setTasks(list);
      setTasksErr("");
      return list;
    } catch (e) {
      setTasksErr((e as Error).message);
      setTasks((t) => t ?? []);
      return null;
    }
  }, []);

  function saveResult(r: Omit<SavedResult, "at">) {
    const doc: SavedResult = { ...r, map: r.map || null, text: r.text ? r.text.slice(0, 120000) : null, at: Date.now() };
    savedRef.current = doc;
    lsSet(KEYS.result, doc);
    setHistory((h) => {
      const next = [doc, ...h.filter((x) => !sameSolve(x, doc))].slice(0, HISTORY_MAX);
      storeHistory(next);
      return next;
    });
  }

  // ---------- start-up ----------
  useEffect(() => {
    let cancelled = false;
    // Data from the removed features stays in Notion; the old per-browser copies go.
    for (const k of [KEYS.mode, KEYS.subjects, KEYS.timetable, KEYS.goal, KEYS.notes, KEYS.topics, KEYS.cards, KEYS.cardsPending, KEYS.decks, KEYS.cardLog, KEYS.buried, KEYS.cardType, KEYS.hint, KEYS.devlog, KEYS.recall, "opti-user"]) lsSet(k, null);
    fetch("/api/status", { cache: "no-store" })
      .then((r) => r.json())
      .then((st: { claude: boolean; notion: boolean }) => {
        if (cancelled) return;
        setSvc({ claude: st.claude, notion: st.notion });
        if (st.notion) loadTasks();
      })
      .catch(() => { if (!cancelled) setSvc({ claude: false, notion: false }); });
    return () => { cancelled = true; };
  }, [loadTasks]);

  // Clock tick while a timer runs.
  useEffect(() => {
    if (!active || active.pausedAt) return;
    const t = setInterval(() => setTick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [active]);

  // A new timer waits at 0:00 until Start is pressed.
  function startTimer(label: string, taskIds: string[]) {
    if (activeRef.current) return "";
    const now = Date.now();
    setActive({ subject: CODE, act: "solve", task: label, taskId: taskIds[0] || null, taskIds, start: now, pausedMs: 0, pausedAt: now });
    return "";
  }
  // Start, or stop, the running timer.
  function toggleTimer() {
    const a = activeRef.current;
    if (!a) return;
    setActive(a.pausedAt ? { ...a, pausedMs: (a.pausedMs || 0) + (Date.now() - a.pausedAt), pausedAt: null } : { ...a, pausedAt: Date.now() });
  }

  const patch = (p: Partial<Result>) => setRes((r) => (r ? { ...r, ...p } : r));

  // Claude answers with a Solve Map (JSON), drawn as a graph: one map per exercise,
  // written side by side. The maps are also kept in Markdown, for Copy.
  async function runMap(o: { jobs: { task: string; exercise: string; prompt: string; workPrompt: string; diagramPrompt: string; media: object }[]; title: string; label: string }) {
    setWsOpen(true);
    const many = o.jobs.length > 1;
    let slots: MapSlot[] = o.jobs.map((j) => ({ task: j.task, exercise: j.exercise, map: null }));
    patch({ maps: slots, status: many ? `Claude is building ${o.jobs.length} solve maps, one per exercise… this can take a minute or two.` : "Claude is solving the exercise and building the map… this can take a minute or two." });
    const ctl = new AbortController();
    ctlRef.current = ctl;
    const effort = speed === "fastest" ? "low" : speed === "thorough" ? "high" : "medium";
    const set = (i: number, x: Partial<MapSlot>) => {
      slots = slots.map((v, k) => (k === i ? { ...v, ...x } : v));
      patch({ maps: slots });
    };
    const ask = (kind: string, prompt: string, media: object) =>
      fetch("/api/claude/json", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, prompt, ...media, effort }), signal: ctl.signal });
    // The General solution's teaching (theory, every rule, a really simple example with
    // every step explained) and its picture: each its own small request next to the map.
    const work = (job: (typeof o.jobs)[number], i: number) => (async () => {
      try {
        const r = await ask("stepwork", job.workPrompt, job.media);
        const j = await r.json().catch(() => ({}));
        if (!r.ok) return set(i, { work: null, workErr: claudeErr(j.code) });
        if (j.data?.error) return set(i, { work: null, workErr: String(j.data.error) });
        const w = cleanWork(j.data);
        set(i, w ? { work: w } : { work: null, workErr: "Claude couldn't write the theory this time." });
      } catch (e) {
        if ((e as Error).name === "AbortError") throw e;
        set(i, { work: null, workErr: "Something went wrong with the theory. Try again." });
      }
    })();
    // No picture (not needed, or it failed) simply means none is shown.
    const picture = (job: (typeof o.jobs)[number], i: number) => (async () => {
      try {
        const r = await ask("mathdiagram", job.diagramPrompt, job.media);
        const j = await r.json().catch(() => ({}));
        set(i, { diagram: r.ok ? cleanDiagram(j.data) : null });
      } catch (e) {
        if ((e as Error).name === "AbortError") throw e;
        set(i, { diagram: null });
      }
    })();
    await Promise.all(o.jobs.map(async (job, i) => {
      const steps = work(job, i), drawing = picture(job, i);
      try {
        const r = await ask("solvemap", job.prompt, job.media);
        const j = await r.json().catch(() => ({}));
        if (!r.ok) return set(i, { err: claudeErr(j.code) });
        if (j.data?.error) return set(i, { err: String(j.data.error) });
        const map = cleanMap(j.data);
        set(i, map ? { map } : { err: "Claude couldn't build a map from this. Try a clearer photo, or name the exercise in the box." });
      } catch (e) {
        if ((e as Error).name === "AbortError") throw e;
        set(i, { err: "Something went wrong with this map. Try again." });
      } finally {
        await Promise.all([steps, drawing]);
      }
    }));
    const done = slots.filter((x) => x.map);
    if (!done.length) return slots.some((x) => x.work) ? undefined : patch({ err: slots.find((x) => x.err)?.err || "No map this time." });
    const text = mapsToMd(slots);
    const title = many ? o.title : o.title + " · " + done[0].map!.title;
    patch({ text, title });
    saveResult({ subject: CODE, act: "solve", task: o.label, title, text, map: done });
  }

  // mat: homework from the Add sheet, solved instead of the Notion homework.
  async function runSolve(n = note.trim(), chosenIds = taskSel, known?: TaskRow[], mat?: { text: string; photos: Photo[] }) {
    if (busy) return;
    const s = MATHS;
    const pics = mat ? mat.photos : photos;
    setRunNo((x) => x + 1);
    setRes({ title: "Solve", task: "", text: "", err: "", tnote: "", status: "", maps: [] });
    if (!svc) return patch({ err: "Still connecting. Wait a few seconds and try again." });
    if (!svc.claude) return patch({ err: CLAUDE_COPY.no_key });
    if (!svc.notion) return patch({ err: "NOTION_TOKEN is missing. Add it to .env.local and restart the dev server." });
    setBusy(true);
    scrollTo(resultRef.current, "start");
    try {
      // Which tasks to send: every ticked one (in Notion order), else the latest unfinished.
      const list = known ? known.filter((t) => t.subject === CODE) : tasks || [];
      const ticked = mat ? [] : list.filter((t) => chosenIds.includes(t.id)).slice(-MAX_TICK);
      const fallback = pics.length || mat ? null : defaultTask(list);
      const chosen = ticked.length ? ticked : fallback ? [fallback] : [];
      const task = chosen[0] || null;
      if (!task && !pics.length && !mat) {
        return patch({ err: `There's no maths homework in Notion yet. Use "Add homework" below, or attach a photo of the task.` });
      }
      let content = "";
      let figures: string[] = [];
      let blocks: { id: string; title: string; md: string }[] = [];
      if (task) {
        patch({ status: `Reading ${chosen.length > 1 ? chosen.length + " tasks" : "the task"} from Notion…` });
        const ids = chosen.map((t) => t.id);
        const j = await getJson("/api/pages?ids=" + ids.join(","));
        const pages = j.pages as { id: string; md: string; images: number }[];
        blocks = ids.map((id) => {
          const t = list.find((x) => x.id === id)!;
          const md = pages.find((p) => p.id === id)?.md || "";
          return { id, title: t.title, md: `## ${t.title}${t.page != null ? ` (${t.page} psl.)` : ""}\n${md}` };
        });
        content = blocks.map((b) => b.md).join("\n\n");
        if (!pics.length) figures = chosen.filter((t) => pages.find((p) => p.id === t.id)?.images).map((t) => t.id);
      }
      const label = chosen.length > 1 ? `${chosen.length} tasks: ${chosen.map((t) => t.title).join(", ")}`.slice(0, 200) : task?.title || n || (mat ? mat.text.split("\n")[0].slice(0, 80) || "Homework from photo" : "Task from photo");
      const many = chosen.length > 1;
      patch({ task: label, tnote: startTimer(label, chosen.map((t) => t.id)), status: many ? `Thinking… ${chosen.length} tasks can take a few minutes.` : "Thinking… this can take up to a minute." });
      const title = "Solve" + (many ? ` · ${chosen.length} tasks` : "");
      const extra = mat ? materialLine(mat.text, pics.length) : photoLine(pics.length ? (task ? "extra" : "attached") : figures.length ? "figures" : null);
      const media = { images: pics.map((p) => ({ data: p.data, mediaType: p.mediaType })), pagePhotos: figures };
      // A map per exercise, each sent only its own page and figures.
      const jobs = many
        ? chosen.map((t) => {
            const b = blocks.find((x) => x.id === t.id)!;
            const own = figures.filter((id) => id === t.id);
            const line = photoLine(pics.length ? "extra" : own.length ? "figures" : null);
            return { task: t.title, exercise: b.md, prompt: solveMapPrompt(s, b.md, n, true) + line, workPrompt: stepWorkPrompt(s, b.md, n, true) + line, diagramPrompt: mathDiagramPrompt(s, b.md, n, true) + line, media: { ...media, pagePhotos: own } };
          })
        : [{ task: label, exercise: mat ? mat.text : content, prompt: solveMapPrompt(s, content, n, !!task && !pics.length) + extra, workPrompt: stepWorkPrompt(s, content, n, !!task && !pics.length) + extra, diagramPrompt: mathDiagramPrompt(s, content, n, !!task && !pics.length) + extra, media }];
      await runMap({ jobs, title, label });
    } catch (e) {
      if (e instanceof UiError) patch({ err: e.message });
      else if ((e as Error).name !== "AbortError") patch({ err: "Something went wrong. Try again." });
    } finally {
      patch({ status: "" });
      setBusy(false);
    }
  }

  // ---------- photos ----------
  async function attachPhotos(files: FileList | File[] | null) {
    setPhotoErr("");
    const list = Array.from(files || []).slice(0, 6 - photos.length);
    const out: Photo[] = [];
    for (const f of list) {
      try { out.push(await readPhoto(f)); } catch (e) { setPhotoErr(photoError(e)); }
    }
    if (out.length) setPhotos((p) => p.concat(out).slice(0, 6));
    if (attachRef.current) attachRef.current.value = "";
  }

  // Step 1 for homework: Claude reads the exercises off photos (or pasted text) and offers them as options.
  async function scanHomework(input: { files?: FileList | null; photos?: Photo[]; text?: string }) {
    const pasted = (input.text || "").trim();
    if (!input.files?.length && !input.photos?.length && !pasted) return;
    setAdding(false);
    setFound(null);
    setScan({ busy: true, text: "Getting it ready…", bad: false });
    try {
      if (!svc?.claude || !svc.notion) throw new UiError("Opti needs both keys in .env.local to read homework.");
      const imgs: Photo[] = (input.photos || []).slice(0, 6);
      for (const f of Array.from(input.files || []).slice(0, 6 - imgs.length)) imgs.push(await readPhoto(f));
      const what = (imgs.length ? (imgs.length === 1 ? "the photo" : imgs.length + " photos") : "") + (imgs.length && pasted ? " and your text" : pasted ? "your text" : "");
      setScan({ busy: true, text: `Claude is reading ${what} to find the exercises…`, bad: false });
      const j = await getJson("/api/tasks/photo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "scan", subject: CODE, images: imgs.map((p) => ({ data: p.data, mediaType: p.mediaType })), text: pasted }),
      });
      setScan(null);
      setPickErr("");
      setFound({ subject: CODE, exercises: j.exercises as FoundExercise[], images: imgs });
    } catch (e) {
      setScan({ busy: false, text: e instanceof UiError ? e.message : photoError(e), bad: true });
    } finally {
      if (scanRef.current) scanRef.current.value = "";
    }
  }

  // The Add sheet finds the exercises first, so they can be ticked and saved to Notion.
  function addMaterial(input: AddInput) {
    return scanHomework(input);
  }

  // Step 2: the exercises go to Notion, the ticked ones as homework and the rest as extra
  // practice; "solve" starts Solve on the homework.
  async function savePicked(_code: string, out: FoundExercise[], homework: FoundExercise[], solve: boolean) {
    if (!found || pickSaving) return;
    setPickSaving(true);
    setPickErr("");
    try {
      let created: TaskRow[] = [];
      let promoted: TaskRow[] = [];
      if (out.length) {
        const j = await getJson("/api/tasks/photo", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode: "save", subject: CODE, exercises: out, images: found.images.map((p) => ({ data: p.data, mediaType: p.mediaType })) }),
        });
        created = j.created as TaskRow[];
        promoted = (j.promoted as TaskRow[] | undefined) || [];
      }
      const all = (tasks || []).map((t) => promoted.find((x) => x.id === t.id) || t).concat(created);
      if (created.length || promoted.length) setTasks(all);
      // The tasks to open: every homework one, new or already in Notion.
      const same = (t: TaskRow, e: FoundExercise) => t.exercise.trim().toLowerCase() === e.exercise.trim().toLowerCase() && (e.page == null || (t.page ?? null) === e.page);
      const ids = [...new Set(homework.map((e) => all.find((t) => same(t, e))?.id).filter((x): x is string => !!x))];
      setFound(null);
      setNote("");
      setTaskSel(ids.slice(0, MAX_TICK));
      const hw = created.filter((t) => t.assigned).concat(promoted);
      const extra = created.filter((t) => !t.assigned);
      const text = [
        hw.length ? `Saved ${hw.length} homework ${hw.length === 1 ? "exercise" : "exercises"}: ${hw.map((t) => t.exercise).join(", ")}.` : "",
        extra.length ? `${extra.length} more went to Extra practice.` : "",
      ].filter(Boolean).join(" ") || "Those are already in Notion.";
      setScan({ busy: false, text, bad: false });
      if (solve && ids.length) runSolve("", ids.slice(0, MAX_TICK), all);
      else scrollTo(panelRef.current, "start");
    } catch (e) {
      setPickErr(e instanceof UiError ? e.message : "Saving failed. Try again.");
    } finally {
      setPickSaving(false);
    }
  }

  // Moves a task between homework and extra practice, here and in Notion.
  function setAssigned(id: string, assigned: boolean) {
    const was = tasks?.find((t) => t.id === id);
    if (!was) return;
    setTasks((list) => list && list.map((t) => (t.id === id ? { ...t, assigned } : t)));
    getJson("/api/tasks/" + id, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ assigned }) }).catch(() => {
      setTasks((list) => list && list.map((t) => (t.id === id ? { ...t, assigned: was.assigned } : t)));
      setTasksErr("Couldn't move the task in Notion. Try again.");
    });
  }

  // ---------- timer ----------
  function finishTimer(status: Session["status"]) {
    const a = activeRef.current;
    if (!a) return;
    const end = a.pausedAt || Date.now();
    setActive(null);
    const ids = a.taskIds?.length ? a.taskIds : a.taskId ? [a.taskId] : [];
    setSessions((cur) => {
      const next = cur.concat({ id: newId(), subject: a.subject, act: a.act, task: a.task || "", start: a.start, end, ms: elapsed(a), status, day: dayKey(a.start), ...(ids.length ? { taskIds: ids } : {}) });
      lsSet(KEYS.sessions, next);
      return next;
    });
    // Solved tasks carry their result into Notion's Status column.
    if (ids.length) {
      const st: TaskStatus = status === "done" ? "Done" : "Not finished";
      setTasks((list) => list && list.map((t) => (ids.includes(t.id) ? { ...t, status: st } : t)));
      for (const id of ids)
        getJson("/api/tasks/" + id, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: st }) }).catch(() =>
          setTasksErr("Couldn't update a task's status in Notion. Change it there by hand."),
        );
    }
  }

  function showTask() {
    if (res && (res.text || res.maps.length)) { setWsOpen(true); return scrollTo(resultRef.current, "start"); }
    if (openSolve(savedRef.current)) return;
    scrollTo(panelRef.current, "start");
  }

  // Opens a saved Solve again.
  function openSolve(r: SavedResult | null) {
    if (busy || !isMap(r)) return false;
    setNote("");
    setRes(fromSaved(r));
    setRunNo((n) => n + 1);
    setWsOpen(true);
    return true;
  }

  // ---------- render ----------
  const notionLoading = !!svc?.notion && !tasks;
  const curTasks = tasks || [];
  const auto = defaultTask(curTasks);
  const nTick = taskSel.filter((id) => curTasks.some((t) => t.id === id)).length;
  const curHw = curTasks.filter((t) => t.assigned);
  const curExtra = curTasks.filter((t) => !t.assigned);
  const status = svc && !svc.notion ? "Notion not available" : !tasks ? "Loading…" : !curHw.length ? "No homework yet" : `${curHw.length} ${curHw.length === 1 ? "task" : "tasks"} · ${curHw.filter((t) => t.status !== "Done").length || "all"} ${curHw.some((t) => t.status !== "Done") ? "to do" : "done"}`;
  const openIds = curHw.filter((t) => t.status !== "Done").map((t) => t.id).slice(-MAX_TICK);
  const tickNote = nTick
    ? `${nTick} ticked. Solve works through ${nTick === 1 ? "it" : "all of them"} in one answer.`
    : photos.length ? "None ticked: Opti uses the task in the attached photo." : auto ? `None ticked: Opti uses the latest unfinished, ${auto.title}.` : "";
  const toggleTask = (id: string) => setTaskSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= MAX_TICK ? s : s.concat(id)));
  // One task in the list: tick it to solve it, or move it between homework and extra practice.
  const taskRow = (t: TaskRow) => {
    const on = taskSel.includes(t.id);
    return (
      <li key={t.id} className={(on ? "on" : "") + (t.status === "Done" ? " isdone" : "")}>
        <label>
          <input type="checkbox" checked={on} disabled={!on && nTick >= MAX_TICK} onChange={() => toggleTask(t.id)} />
          <span className="tname">{t.page != null ? `p. ${t.page} · ` : ""}{t.title}</span>
        </label>
        {t.status !== "To do" && <span className={"pill " + (t.status === "Done" ? "done" : "nd")}>{t.status === "Done" ? "Done" : "Not finished"}</span>}
        <button className="linkbtn mv" type="button" onClick={() => setAssigned(t.id, !t.assigned)} aria-label={t.assigned ? `Move ${t.title} to extra practice` : `Make ${t.title} homework`}>{t.assigned ? "Move to extra" : "Make homework"}</button>
        <a className="linkbtn" href={t.url} target="_blank" rel="noreferrer" aria-label={`Open ${t.title} in Notion`}>Notion</a>
      </li>
    );
  };

  const pinTitle = (r: Result) => "Maths · " + (r.task || "Exercise");

  async function copy() {
    try { await navigator.clipboard.writeText(res?.text || ""); setCopyLbl("Copied"); }
    catch { setCopyLbl("Copy failed"); }
    setTimeout(() => setCopyLbl("Copy"), 1500);
  }

  // A sheet covers the page: the toolbar steps aside.
  const barHidden = wsOpen || adding || !!found;

  return (
    <div className="wrap">
      <header className="top">
        <Logo />
        <div className="chips">
          <span className="chip"><span className={"dot" + (svc ? (svc.claude ? " ok" : " bad") : "")} />{!svc ? "Connecting to Claude…" : svc.claude ? "Claude ready" : "Claude key missing"}</span>
          <span className="chip"><span className={"dot" + (!svc || notionLoading ? "" : svc.notion && !tasksErr ? " ok" : " bad")} />{!svc ? "Connecting to Notion…" : !svc.notion ? "Notion token missing" : notionLoading ? "Reading OPTI…" : tasksErr ? "Notion problem" : "Notion · OPTI"}</span>
        </div>
      </header>

      {active && (
        <div className="timer" role="region" aria-label="Running timer">
          <div className="who">
            <span className="swatch" style={{ background: MATHS.color }} />
            <span><b>Solve</b><br /><span>{active.task || "Latest task"}</span></span>
          </div>
          <div className={"clock" + (active.pausedAt ? " paused" : "")} aria-live="off">{clock(elapsed(active))}</div>
          <div className="actions">
            <button className="btn ghost sm" type="button" onClick={showTask}>Show task</button>
            <button className={"btn sm" + (active.pausedAt ? "" : " ghost")} type="button" onClick={toggleTimer}>{active.pausedAt ? "Start" : "Stop"}</button>
            <button className="btn ghost sm" type="button" onClick={() => finishTimer("done")}>Finished</button>
            <button className="btn ghost sm" type="button" onClick={() => finishTimer("notdone")}>Didn&apos;t finish</button>
            <button className="linkbtn" type="button" onClick={() => (discardArmed ? setActive(null) : armDiscard())}>{discardArmed ? "Tap again to discard" : "Discard"}</button>
          </div>
        </div>
      )}

      {svc && (!svc.claude || !svc.notion) && <div className="msg warn" role="status">{SETUP_MSG}</div>}
      {tasksErr && <div className="msg bad" role="alert">{tasksErr}</div>}

      <main style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        <div>
          <h1>Solve</h1>
          <p className="note">Your maths homework, solved step by step. Tick a task or attach a photo, then press Solve.</p>
        </div>

        <div className="card" ref={panelRef}>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div className="outhead">
              <span className="lbl" id="taskLbl">Tasks <span style={{ color: "var(--muted)", fontWeight: 400 }}>· {status}</span></span>
              <div className="actions">
                {openIds.length > 1 && <button className="linkbtn" type="button" onClick={() => setTaskSel(openIds)}>Tick unfinished</button>}
                {nTick > 0 && <button className="linkbtn" type="button" onClick={() => setTaskSel([])}>Clear</button>}
              </div>
            </div>
            {curHw.length ? (
              <ul className="tasklist" aria-labelledby="taskLbl">
                {curHw.slice().reverse().map((t) => taskRow(t))}
              </ul>
            ) : (
              <p className="note">{curExtra.length ? "No homework set. Everything here is extra practice." : "No homework saved yet."}</p>
            )}
            {curExtra.length > 0 && (
              <details className="extra">
                <summary>Extra practice <span className="note" style={{ display: "inline" }}>({curExtra.length}, doesn&apos;t count toward your homework)</span></summary>
                <ul className="tasklist">
                  {curExtra.slice().reverse().map((t) => taskRow(t))}
                </ul>
              </details>
            )}
            {tickNote && <p className="note">{tickNote}</p>}
          </div>

          <button className="act hero" type="button" disabled={busy} onClick={() => runSolve()}>
            <b>Solve<span className="go" aria-hidden="true">→</span></b>
            <small>Key rules, a simple example, then the full solution as a map</small>
          </button>

          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <label className="lbl" htmlFor="note">Anything to add? <span style={{ color: "var(--muted)", fontWeight: 400 }}>(optional, e.g. &quot;only part b&quot; or &quot;explain simpler&quot;)</span></label>
            <input className="field" id="note" type="text" autoComplete="off" value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); runSolve(); } }} />
          </div>

          <div className="photos">
            <input ref={attachRef} type="file" accept="image/*" multiple hidden onChange={(e) => attachPhotos(e.target.files)} />
            <input ref={scanRef} type="file" accept="image/*" multiple hidden onChange={(e) => scanHomework({ files: e.target.files })} />
            <div className="photobtns">
              <button className="btn ghost sm" type="button" disabled={busy || !!scan?.busy || photos.length >= 6} onClick={() => attachRef.current?.click()}>Attach photo</button>
              <button className="btn ghost sm" type="button" disabled={!!scan?.busy} onClick={() => scanRef.current?.click()}>{scan?.busy ? "Saving…" : "Save homework from photo"}</button>
            </div>
            <p className="note">Attach a photo to Solve straight from it. Save homework from photo reads the exercises and adds them to Notion.</p>
            {photos.length > 0 && (
              <ul className="thumbs" aria-label="Attached photos">
                {photos.map((p, i) => (
                  <li key={i}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.preview} alt={`Attached photo ${i + 1}`} />
                    <button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => setPhotos((list) => list.filter((_, k) => k !== i))}>×</button>
                  </li>
                ))}
              </ul>
            )}
            {photoErr && <div className="msg bad" role="alert">{photoErr}</div>}
            {scan && (
              <div className={"msg " + (scan.bad ? "bad" : scan.busy ? "" : "ok")} role="status">
                {scan.busy && <span className="spin" aria-hidden="true" />} {scan.text}
                {!scan.busy && <button type="button" className="linkbtn" style={{ marginLeft: 8 }} onClick={() => setScan(null)}>Close</button>}
              </div>
            )}
          </div>
        </div>

        {res && (
          <div className="card" ref={resultRef} aria-live="polite">
            <div className="outhead">
              <h1>{res.title}</h1>
              <div className="actions">
                {!busy && res.text && <button className="btn ghost sm" type="button" onClick={copy}>{copyLbl}</button>}
                {busy && <button className="btn ghost sm" type="button" onClick={() => ctlRef.current?.abort()}>Stop</button>}
              </div>
            </div>
            {res.status && <div className="status"><span className="spin" aria-hidden="true" /><span>{res.status}</span></div>}
            {res.err && <div className="msg bad" role="alert">{res.err}</div>}
            {res.tnote && <div className="msg warn" role="status">{res.tnote}</div>}
            {(res.maps.length > 0 || !busy) && !res.err && (
              <div className="wsopen">
                <p className="note">{mapNote(res.maps, busy)}</p>
                <button className="btn" type="button" onClick={() => setWsOpen(true)}>Open map</button>
              </div>
            )}
          </div>
        )}
      </main>

      <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { setShot(Array.from(e.target.files || [])); e.target.value = ""; }} />
      {adding && <AddHomework shot={shot} onSubmit={addMaterial} onClose={closeAdd} />}
      {found && <PhotoTasks pick={found} subjects={[MATHS]} saving={pickSaving} err={pickErr} onSave={savePicked} onClose={() => { if (!pickSaving) setFound(null); }} />}

      {wsOpen && res && (
        <SolveMap
          key={runNo}
          title={res.title}
          task={res.task}
          maps={res.maps}
          streaming={busy}
          status={res.status}
          err={res.err}
          tnote={res.tnote}
          onPin={(md) => movePin(newPin(pinTitle(res), md, pin), true)}
          onCopy={copy}
          copyLbl={copyLbl}
          onStop={() => ctlRef.current?.abort()}
          onClose={closeWs}
          tutor={TUTOR}
          timer={active ? {
            time: clock(elapsed(active)),
            running: !active.pausedAt,
            onToggle: toggleTimer,
            onFinish: (done) => { finishTimer(done ? "done" : "notdone"); closeWs(); },
          } : null}
        />
      )}
      {pin && <PinnedExercise pin={pin} onChange={movePin} onClose={unpin} />}
      <BottomBar
        hidden={barHidden}
        history={history}
        busy={busy}
        adding={!!scan?.busy}
        onAdd={openAdd}
        onOpen={(r) => { openSolve(r); }}
      />
    </div>
  );
}
