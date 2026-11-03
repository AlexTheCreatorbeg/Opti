"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CLAUDE_COPY, UiError, claudeErr, getJson, readStream } from "@/lib/client";
import { photoError, readPhoto } from "@/lib/photos";
import { READING_TOPICS, cardsPrompt, physPartPrompt, physSectionLine, physSolvePrompt, physSplitPrompt, conspectPrompt, exploreCardsPrompt, exploreConspectPrompt, extractTheory, learnPartPrompt, learnPrompt, materialLine, photoLine, solveMapPrompt, solvePartPrompt, stepWorkPrompt, readingPrompt, solvePrompt, vocabPrompt, type MaterialKind } from "@/lib/prompts";
import { cleanMap, cleanSlots, mapsToMd, splitExercise, type MapSlot } from "@/lib/solveMap";
import { cleanWork } from "@/lib/stepWork";
import { PHYS_SECTIONS, chunkParts, cleanPhys, joinSections, cleanPhysSlots, cleanSplit, physSlotsToMd, wholePhys, type PhysExercise, type PhysSlot } from "@/lib/physSolve";
import { loadCache } from "@/lib/cardSync";
import { KEYS, lsGet, lsSet, newId } from "@/lib/storage";
import { loadDefaultLayout, loadSpeed, sameLayout, saveDefaultLayout, saveSpeed, type Layout, type Speed } from "@/lib/layout";
import { PART_HEAD, PART_KEYS, joinParts, partLabel, splitSolve, type PartKey } from "@/lib/solveParts";
import { ACT_NAME, FEATURES, MODES, SUBJECTS, TITLES, featureInfo, findSubject, modeInfo, subjectByCode, subjectColor, subjectMode, type Act, type Feature, type Mode, type Subject, type SubjectCode } from "@/lib/subjects";
import { clock, dayKey } from "@/lib/time";
import { cleanTT, type Day } from "@/lib/timetable";
import { daysUntil as daysUntilOf, isUpcoming, whenText } from "@/lib/tests";
import { nameNotes } from "@/lib/notebook";
import { elapsed, type Active, type Card, type Note, type NoteRow, type Offer, type Photo, type SavedResult, type Session, type TaskRow, type TaskStatus, type TestRow, type EventRow, type FoundExercise, type VocabWord } from "@/lib/types";
import AddHomework, { type AddInput } from "./AddHomework";
import { SaveToDeck } from "./CardSheets";
import Dashboard from "./Dashboard";
import DevLog from "./DevLog";
import Flashcards from "./Flashcards";
import Homework from "./Homework";
import Notebook from "./Notebook";
import PhotoTasks, { type PhotoPick } from "./PhotoTasks";
import PinnedExercise, { fitPin, newPin, type Pin } from "./PinnedExercise";
import Poems, { AddPoem, addPoem } from "./Poems";
import Prose from "./Prose";
import Settings from "./Settings";
import Revise, { type RevView } from "./Revise";
import Tests from "./Tests";
import PhysSolve from "./PhysSolve";
import SolveMap from "./SolveMap";
import SolveWorkspace from "./SolveWorkspace";
import SubjectEditor from "./SubjectEditor";
import Timetable from "./Timetable";
import Calendar from "./Calendar";
import { useArmed } from "./useArmed";

// "59 psl., 11" or "59 psl., 11, 12" — groups exercises by textbook page.
// The language a subject's notes are named in.
const noteLang = (s: Subject): "lt" | "en" => (s.lang === "en" || s.kind === "eng" ? "en" : "lt");

function exerciseRef(rows: TaskRow[]) {
  const byPage = new Map<string, string[]>();
  for (const t of rows) {
    const ex = (t.exercise || "").trim();
    if (!ex && t.page == null) continue;
    const key = t.page != null ? `${t.page} psl.` : "";
    byPage.set(key, [...(byPage.get(key) || []), ...(ex ? [ex] : [])]);
  }
  return [...byPage].map(([pg, exs]) => [pg, exs.join(", ")].filter(Boolean).join(", ")).join("; ");
}


type Tab = "home" | "subjects" | "revise" | "notes" | "stats" | "timetable" | "settings";
// The rail's tabs. Explore has no timetable or tests (Revise is just flashcards there), and calls its subjects topics.
const tabsFor = (mode: Mode): [Tab, string, string][] => [
  ["home", "tabHome", "Dashboard"],
  ["subjects", "tabSubjects", modeInfo(mode).things],
  ["revise", "tabRevise", "Revise"],
  ["stats", "tabStats", "Progress"],
  ...(mode === "school" ? [["timetable", "tabTimetable", "Calendar"] as [Tab, string, string]] : []),
  ["notes", "tabNotes", "Notebook"],
  ["settings", "tabSettings", "Settings"],
];

// The rail's tab icons (24 px line icons, drawn in the text colour).
const GEAR = <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>;
const TAB_ICON: Record<Tab, React.ReactNode> = {
  // a cog: settings
  settings: GEAR,
  // a gauge: the dashboard
  home: <><path d="M3.5 17a8.5 8.5 0 1 1 17 0" /><path d="M12 17l4.5-5" /><circle cx="12" cy="17" r="1.4" /><path d="M6 12.5l1.2.7M12 6.5V8M18 12.5l-1.2.7" /></>,
  // four tiles: one per subject
  subjects: <><rect x="3.5" y="3.5" width="7" height="7" rx="1.8" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.8" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.8" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.8" /></>,
  // two cards, one behind the other, the front one ticked: tests and their flashcards
  revise: <><rect x="7.5" y="3.5" width="13" height="15" rx="2" /><path d="M16.5 20.5H6A2.5 2.5 0 0 1 3.5 18V7.5" /><path d="m11 11 2 2 4-4.5" /></>,
  // a rising chart: study time and finished work
  stats: <><path d="M4 20h16" /><path d="M6.5 16.5v-4M11 16.5V9M15.5 16.5v-6M20 16.5V5.5" /></>,
  // a calendar page
  timetable: <><rect x="3.5" y="5" width="17" height="15.5" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4M7.5 14h2M11 14h2M14.5 14h2M7.5 17h2M11 17h2" /></>,
  // a notebook with a spine and lines
  notes: <><path d="M6 3.5h11.5a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5H6z" /><path d="M6 3.5v17M4 7.5h4M4 12h4M4 16.5h4M10.5 8h5.5M10.5 11.5h5.5" /></>,
};
const HASH: Record<string, Tab> = { "#settings": "settings", "#home": "home", "#dashboard": "home", "#subjects": "subjects", "#timetable": "timetable", "#homework": "stats", "#progress": "stats", "#notebook": "notes", "#revise": "revise", "#tests": "revise", "#flashcards": "revise", "#cards": "revise", "#poems": "revise" };
// The Revise tab's parts, shown under it on the rail.
const REV_SUBS: [RevView, string, React.ReactNode][] = [
  // a clipboard with a tick: tests
  ["tests", "Tests", <><rect x="5" y="4.5" width="14" height="16" rx="2.2" /><path d="M9 4.5V3.5h6v1M9 13l2.2 2.2L15.5 11" /></>],
  // two cards fanned out: flashcards
  ["cards", "Flashcards", <><rect x="8" y="6" width="12" height="14" rx="2" /><path d="M16 6V5a1.5 1.5 0 0 0-1.5-1.5H5.5A1.5 1.5 0 0 0 4 5v11a1.5 1.5 0 0 0 1.5 1.5H8" /><path d="M11.5 11.5h5M11.5 14.5h3.5" /></>],
  // a quill: poems
  ["poems", "Poems", <><path d="M20 4c-6 0-11 4.5-12.5 11.5L6 20" /><path d="M20 4c0 6-3.5 10.5-11.5 11.5" /><path d="M9.5 11.5h5" /></>],
];
const HASH_REV: Record<string, RevView> = { "#tests": "tests", "#flashcards": "cards", "#cards": "cards", "#poems": "poems" };

const SETUP_MSG = "Opti needs its keys. Add ANTHROPIC_API_KEY and NOTION_TOKEN to .env.local (see .env.example), then restart the dev server.";
const MATERIAL_LABEL: Record<MaterialKind, string> = { homework: "Homework from photo", material: "Study material" };
const KIND_LABEL ={ formulas: "Formulas", conspect: "Conspect", cards: "Flashcards", solution: "Solution", review: "Test review", mock: "Practice test", theory: "Theory" } as const;

interface Result {
  subject: SubjectCode;
  act: Act | null;
  title: string;
  task: string; // the task's label, e.g. for the pinned exercise
  writing: PartKey[]; // Solve: the parts still being written
  view: "answer" | "cards" | "vocab" | null;
  text: string;
  cards: Card[];
  words: VocabWord[];
  err: string;
  tnote: string;
  status: string;
  maps?: MapSlot[]; // maths Solve: a Solve Map per exercise; unset for other answers
  phys?: PhysSlot[]; // physics Solve: a textbook-style solution per exercise; unset for other answers
}

// Maths homework is solved as a Solve Map instead of the four blocks.
const usesMap = (s: Subject) => s.kind === "calc" && subjectMode(s) === "school";
// Physics homework is solved the textbook's way (Duota, Sprendimas, Atsakymas) with a diagram.
const usesPhys = (s: Subject) => s.kind === "phys" && subjectMode(s) === "school";
// Lietuvių kalba gets a Poem button: poems learned by heart, kept on the Revise tab.
const poemsOn = (s: Subject) => s.kind === "lt" && subjectMode(s) === "school";

// The line under a finished Solve Map, before it is opened.
function mapNote(maps: MapSlot[], busy: boolean) {
  const done = maps.filter((x) => x.map);
  if (busy) return maps.length > 1 ? `Building ${maps.length} solve maps (${done.length} ready)…` : "Building the solve map…";
  if (!done.length) return "No map this time.";
  if (done.length > 1) return `Your ${done.length} solve maps are ready, one per exercise.`;
  const m = done[0].map!;
  return `Your solve map is ready: one method in ${m.steps.length} ${m.steps.length === 1 ? "step" : "steps"}${m.cases.length ? `, ${m.cases.length} special ${m.cases.length === 1 ? "case" : "cases"}` : ""}, ${m.parts.length} ${m.parts.length === 1 ? "part" : "parts"}.`;
}

// One physics exercise (a Notion task, or the attached material) to read and solve.
// local: the exercise already split from Notion text; else Claude reads it with splitPrompt.
interface PhysJob {
  task: string;
  exercise: string;
  content: string; // the Notion page, sent with every request
  note: string;
  extra: string; // the line about photos or material
  media: { images: { data: string; mediaType: string }[]; pagePhotos: string[] };
  local: PhysExercise | null;
  splitPrompt: string;
  wholePrompt: string;
}

// The line under a finished physics solution, before it is opened.
function physNote(slots: PhysSlot[], busy: boolean) {
  const done = slots.filter((x) => x.sol);
  if (busy) return slots.length > 1 ? `Solving ${slots.length} exercises (${done.length} ready)…` : "Solving the exercise and drawing the diagram…";
  if (!done.length) return "No solution this time.";
  if (done.length > 1) return `Your ${done.length} solutions are ready, one per exercise.`;
  const p = done[0].sol!;
  return `Your solution is ready: a simple example, ${p.formulas.length} ${p.formulas.length === 1 ? "formula" : "formulas"}, the quantities to find and the full solution with a diagram.`;
}

// A result saved on this device, shown again.
const fromSaved = (r: SavedResult): Result => ({
  subject: r.subject,
  act: r.act,
  title: r.title || r.subject + " · " + (ACT_NAME[r.act] || "Result"),
  task: r.task || "",
  writing: [],
  view: r.cards?.length ? "cards" : r.words?.length ? "vocab" : "answer",
  text: r.text || "",
  cards: r.cards || [],
  words: r.words || [],
  err: "",
  tnote: "",
  status: "",
  ...(r.map ? { maps: cleanSlots(r.map, r.task || "") } : {}),
  ...(r.phys ? { phys: cleanPhysSlots(r.phys, r.task || "") } : {}),
});
const hasContent = (r: SavedResult) => !!(r.text || r.cards?.length || r.words?.length);

const vocabText = (words: VocabWord[]) => words.map((w, i) => `${i + 1}. ${w.word} (${w.pos}): ${w.meaning} | LT: ${w.lt}\n   ${w.example}`).join("\n");
const MAX_MATERIAL = 30000;

interface Scan { from: "panel" | "side"; subject: SubjectCode | null; busy: boolean; text: string; bad: boolean }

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
  const tim = lsGet<unknown>(KEYS.timetable, null);
  const restore = active && saved && saved.subject === active.subject && hasContent(saved) ? saved : null;
  const res: Result | null = restore ? fromSaved(restore) : null;
  return {
    tab: HASH[location.hash] || ("home" as Tab),
    rev: HASH_REV[location.hash] || ("tests" as RevView),
    mode: (lsGet<string>(KEYS.mode, "school") === "explore" ? "explore" : "school") as Mode,
    sessions: lsGet<Session[]>(KEYS.sessions, []),
    goalMin: lsGet<number | null>(KEYS.goal, null),
    tt: tim ? cleanTT(tim) : null,
    pin: (() => { const p = lsGet<Pin | null>(KEYS.pinned, null); return p && p.md ? fitPin(p) : null; })(),
    active,
    saved,
    res,
    lastSolve: restore && restore.act === "solve" && restore.text ? { subject: restore.subject, task: restore.task, taskId: active?.taskId || null, text: restore.text } : null,
  };
}

export default function Opti() {
  const [init] = useState(loadInitial);
  const [tab, setTab] = useState<Tab>(init.tab);
  const [mode, setModeState] = useState<Mode>(init.mode);
  const [svc, setSvc] = useState<{ claude: boolean; notion: boolean } | null>(null);
  const [tasks, setTasks] = useState<TaskRow[] | null>(null);
  const [tasksErr, setTasksErr] = useState("");
  const [notes, setNotes] = useState<NoteRow[] | null>(null);
  const [notesErr, setNotesErr] = useState("");
  const [tests, setTests] = useState<TestRow[] | null>(null);
  const [testsErr, setTestsErr] = useState("");
  const [openTest, setOpenTest] = useState<string | null>(null); // the test open on the Revise tab
  const [poemAdd, setPoemAdd] = useState<SubjectCode | null>(null); // the Poem button's sheet, for this subject
  const [poemStart, setPoemStart] = useState<string | null>(null); // a poem just added there, opened on the Revise tab
  const [revView, setRevView] = useState<RevView>(init.rev); // Tests, Flashcards or Poems on the Revise tab
  const [deckStart, setDeckStart] = useState<{ deck: string; study: boolean } | null>(null); // a deck Flashcards opens on
  const [events, setEvents] = useState<EventRow[] | null>(null); // school events on the Calendar tab
  const [eventsErr, setEventsErr] = useState("");
  const [ttOpen, setTtOpen] = useState(false); // the Calendar tab shows the weekly timetable
  const [calDay, setCalDay] = useState<string | null>(null); // the day the Calendar opens on, from the dashboard
  const [current, setCurrent] = useState<SubjectCode | null>(init.res?.subject ?? null);
  const [taskSel, setTaskSel] = useState<string[]>([]); // ticked task ids; none = the latest unfinished
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [photoErr, setPhotoErr] = useState("");
  const [scan, setScan] = useState<Scan | null>(null);
  const [found, setFound] = useState<(PhotoPick & { from: Scan["from"]; images: Photo[] }) | null>(null);
  const [pickSaving, setPickSaving] = useState(false);
  const [pickErr, setPickErr] = useState("");
  const [res, setRes] = useState<Result | null>(init.res);
  const [busy, setBusy] = useState(false);
  const [ci, setCi] = useState(0);
  const [showAns, setShowAns] = useState(false);
  const [copyLbl, setCopyLbl] = useState("Copy");
  const [material, setMaterial] = useState(""); // English tools: pasted or dropped text
  const [dragOn, setDragOn] = useState(false);
  const [pin, setPin] = useState<Pin | null>(init.pin); // exercise pinned on screen
  const [runNo, setRunNo] = useState(0); // a new answer starts the Solve workspace fresh
  const [wsOpen, setWsOpen] = useState(false); // the Solve workspace
  const [defLayout, setDefLayout] = useState<Layout>(loadDefaultLayout); // Settings' default layout
  const [layout, setLayout] = useState<Layout>(defLayout); // this solution's layout
  const [speed, setSpeed] = useState<Speed>(loadSpeed);
  const closeWs = useCallback(() => setWsOpen(false), []);

  const [sessions, setSessions] = useState<Session[]>(init.sessions);
  const [active, setActiveState] = useState<Active | null>(init.active);
  const [goalMin, setGoalMin] = useState<number | null>(init.goalMin);
  const [tt, setTt] = useState<Day[] | null>(init.tt);
  const [offer, setOffer] = useState<Offer | null>(null);
  const [, setTick] = useState(0);
  const [discardArmed, armDiscard] = useArmed();
  const [clearArmed, armClear] = useArmed();
  const [clearing, setClearing] = useState(false);
  const [clearMsg, setClearMsg] = useState<{ subject: SubjectCode; text: string; bad: boolean } | null>(null);

  const activeRef = useRef<Active | null>(init.active);
  const savedRef = useRef<SavedResult | null>(init.saved);
  const lastSolve = useRef<{ subject: SubjectCode; task: string; taskId: string | null; text: string } | null>(init.lastSolve);
  const ctlRef = useRef<AbortController | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const attachRef = useRef<HTMLInputElement>(null);
  const scanRef = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState<false | "side" | "notes">(false); // the Add material sheet, opened from the side button or the Notebook
  const [theoryIn, setTheoryIn] = useState<AddInput | null>(null); // material on its way to the Notebook as theory
  const [custom, setCustom] = useState<Subject[]>(() => lsGet<Subject[]>(KEYS.subjects, [])); // the student's own subjects
  const [editing, setEditing] = useState<Subject | "new" | null>(null); // the subject editor
  const [newName, setNewName] = useState(""); // a name suggested for a new topic
  const [toDeck, setToDeck] = useState(false); // the Add to deck sheet for a result's flashcards
  const subjects = useMemo(() => SUBJECTS.concat(custom), [custom]);
  // Everything shown belongs to the current mode; the rest waits in the other one.
  const modeSubjects = useMemo(() => subjects.filter((s) => subjectMode(s) === mode), [subjects, mode]);
  const schoolSubjects = useMemo(() => subjects.filter((s) => subjectMode(s) === "school"), [subjects]);
  const inMode = (code: string) => modeSubjects.some((s) => s.code === code);
  const byCode = (code: string) => findSubject(subjects, code);
  // The tutor chat in Solve: the subject's name and the language Claude answers in.
  const tutorFor = (code: string) => { const s = byCode(code); return { subject: s?.name || code, lang: s?.lang || "lt" } as const; };
  const closeEditor = useCallback(() => setEditing(null), []);
  const closeAdd = useCallback(() => setAdding(false), []);
  // On a phone, Add homework opens the camera straight away; the shot lands in the sheet.
  const camRef = useRef<HTMLInputElement>(null);
  const [shot, setShot] = useState<File[]>([]);
  const openAdd = (from: "side" | "notes" = "side") => {
    setShot([]);
    setAdding(from);
    if (matchMedia("(pointer: coarse)").matches) camRef.current?.click();
  };

  // ---------- storage ----------
  const setActive = useCallback((a: Active | null) => {
    activeRef.current = a;
    setActiveState(a);
    lsSet(KEYS.active, a);
  }, []);
  useEffect(() => { lsSet(KEYS.sessions, sessions); }, [sessions]);
  useEffect(() => { lsSet(KEYS.goal, goalMin); }, [goalMin]);
  useEffect(() => { lsSet(KEYS.timetable, tt ? { days: tt } : null); }, [tt]);
  // The mode tints the whole page (see globals.css), dialogs included.
  useEffect(() => { document.documentElement.dataset.mode = mode; lsSet(KEYS.mode, mode); }, [mode]);

  function setMode(m: Mode) {
    if (m === mode) return;
    setModeState(m);
    setOffer(null);
    if (tab === "timetable" && m === "explore") setTab("home");
    const keep = current && findSubject(subjects, current) && subjectMode(findSubject(subjects, current)!) === m;
    if (!keep) { setCurrent(null); setTaskSel([]); setPhotos([]); setNote(""); }
  }
  // Opens a tab. "tests", "cards" and "poems" are the parts of the Revise tab.
  function goTab(t: Tab | RevView) {
    setDeckStart(null);
    setCalDay(null);
    if (t === "tests" || t === "cards" || t === "poems") { setRevView(t); setTab("revise"); }
    else setTab(t);
  }
  function openTestTab(id: string) {
    setOpenTest(id);
    goTab("tests");
  }
  // A test's deck, studied in Flashcards.
  function studyDeck(deck: string) {
    setDeckStart({ deck, study: true });
    setRevView("cards");
    setTab("revise");
  }
  const movePin = useCallback((p: Pin, save: boolean) => { setPin(p); if (save) lsSet(KEYS.pinned, p); }, []);
  const unpin = useCallback(() => { setPin(null); lsSet(KEYS.pinned, null); }, []);

  // ---------- Notion ----------
  const loadTasks = useCallback(async () => {
    try {
      const j = await getJson("/api/tasks");
      setTasks(j.tasks as TaskRow[]);
      setTasksErr("");
      return j.tasks as TaskRow[];
    } catch (e) {
      setTasksErr((e as Error).message);
      setTasks((t) => t ?? []);
      return null;
    }
  }, []);

  const loadSubjects = useCallback(async () => {
    try {
      const j = await getJson("/api/subjects");
      setCustom(j.subjects as Subject[]);
      lsSet(KEYS.subjects, j.subjects);
    } catch {
      // Keeps the copy saved on this device; the built-in subjects work either way.
    }
  }, []);

  const loadNotes = useCallback(async () => {
    try {
      const j = await getJson("/api/notes");
      setNotes(j.notes as NoteRow[]);
      setNotesErr("");
    } catch (e) {
      setNotesErr((e as Error).message);
      setNotes((n) => n ?? []);
    }
  }, []);

  const loadTests = useCallback(async () => {
    try {
      const j = await getJson("/api/tests");
      setTests(j.tests as TestRow[]);
      setTestsErr("");
    } catch (e) {
      setTestsErr((e as Error).message);
      setTests((t) => t ?? []);
    }
  }, []);

  const loadEvents = useCallback(async () => {
    try {
      const j = await getJson("/api/events");
      setEvents(j.events as EventRow[]);
      setEventsErr("");
    } catch (e) {
      setEventsErr((e as Error).message);
      setEvents((t) => t ?? []);
    }
  }, []);

  // Notes saved in this browser before the Notebook moved to Notion go there once.
  const moveLocalNotes = useCallback(async (seedNotes: Note[], list: TaskRow[] | null) => {
    if (lsGet(KEYS.notesMoved, false)) return;
    const local = lsGet<Note[]>(KEYS.notes, []);
    const all = local.concat(seedNotes.filter((x) => !local.some((l) => l.id === x.id)));
    for (const n of all.sort((a, b) => a.created - b.created)) {
      const t = (list || []).find((x) => x.subject === n.subject && x.title === n.task);
      await getJson("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject: n.subject, kind: n.kind, title: n.title, taskId: t?.id || null, md: n.md }),
      });
    }
    lsSet(KEYS.notesMoved, true);
  }, []);

  // ---------- result restore ----------
  const restoreResult = useCallback((r: SavedResult | null, scroll: boolean) => {
    if (!r || !r.subject || !hasContent(r)) return false;
    setCurrent(r.subject);
    setNote("");
    if (r.cards?.length) { setCi(0); setShowAns(false); }
    if (r.act === "solve" && r.text) lastSolve.current = { subject: r.subject, task: r.task, taskId: activeRef.current?.taskId || null, text: r.text };
    setRes(fromSaved(r));
    setRunNo((n) => n + 1);
    if (scroll) scrollTo(resultRef.current, "start");
    return true;
  }, []);

  function saveResult(r: Omit<SavedResult, "at">) {
    const doc: SavedResult = { ...r, map: r.map || null, phys: r.phys || null, text: r.text ? r.text.slice(0, 120000) : null, cards: r.cards ? r.cards.slice(0, 60) : null, words: r.words ? r.words.slice(0, 60) : null, at: Date.now() };
    savedRef.current = doc;
    lsSet(KEYS.result, doc);
  }

  // ---------- start-up ----------
  useEffect(() => {
    let cancelled = false;
    fetch("/api/status", { cache: "no-store" })
      .then((r) => r.json())
      .then(async (st: { claude: boolean; notion: boolean; seed: { timetable?: unknown; sessions?: Session[]; notes?: Note[] } | null }) => {
        if (cancelled) return;
        setSvc({ claude: st.claude, notion: st.notion });
        // One-time carry-over of the data saved in the claude.ai artifact.
        if (st.seed && !lsGet(KEYS.seeded, false)) {
          const seed = st.seed;
          if (seed.sessions?.length) setSessions((cur) => cur.concat(seed.sessions!.filter((x) => !cur.some((c) => c.id === x.id))));
          if (seed.timetable) setTt((cur) => (cur?.length ? cur : cleanTT(seed.timetable)));
          lsSet(KEYS.seeded, true);
        }
        if (!st.notion) return;
        loadSubjects();
        loadTests();
        loadEvents();
        const list = await loadTasks();
        if (cancelled) return;
        if (list) await moveLocalNotes(st.seed?.notes || [], list).catch(() => {});
        if (!cancelled) loadNotes();
      })
      .catch(() => { if (!cancelled) setSvc({ claude: false, notion: false }); });
    return () => { cancelled = true; };
  }, [loadTasks, loadNotes, loadSubjects, loadTests, loadEvents, moveLocalNotes]);

  // Clock tick while a timer runs.
  useEffect(() => {
    if (!active || active.pausedAt) return;
    const t = setInterval(() => setTick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [active]);

  // ---------- subjects ----------
  const subjTasks = (code: SubjectCode) => (tasks || []).filter((t) => t.subject === code);

  function pick(code: SubjectCode) {
    if (code !== current) { setTaskSel([]); setPhotos([]); setPhotoErr(""); }
    setCurrent(code);
    setNote("");
    scrollTo(panelRef.current, "nearest");
  }

  // A new timer waits at 0:00 until Start is pressed; studying for a test starts it at once.
  function startTimer(s: Subject, act: Act, label: string, taskIds: string[], testId?: string) {
    const a = activeRef.current;
    if (a) return a.subject === s.code && !testId ? "" : `Your ${a.subject} timer is still running. Press Finished on it to start a new one.`;
    const now = Date.now();
    setActive({ subject: s.code, act, task: label, taskId: taskIds[0] || null, taskIds, ...(testId ? { testId } : {}), start: now, pausedMs: 0, pausedAt: testId ? null : now });
    return "";
  }
  // Start, or stop, the running timer.
  function toggleTimer() {
    const a = activeRef.current;
    if (!a) return;
    setActive(a.pausedAt ? { ...a, pausedMs: (a.pausedMs || 0) + (Date.now() - a.pausedAt), pausedAt: null } : { ...a, pausedAt: Date.now() });
  }

  const patch = (p: Partial<Result>) => setRes((r) => (r ? { ...r, ...p } : r));

  // Repaints at most every 900 ms so MathJax keeps up with a stream.
  function painter(paint: () => void) {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let last = 0;
    const run = () => { timer = null; last = Date.now(); paint(); };
    return {
      schedule: () => { if (!timer) timer = setTimeout(run, Math.max(0, 900 - (Date.now() - last))); },
      stop: () => { if (timer) clearTimeout(timer); timer = null; },
    };
  }

  // Streams the answer into the result.
  async function streamAnswer(body: object): Promise<string | null> {
    const ctl = new AbortController();
    ctlRef.current = ctl;
    let text = "";
    const p = painter(() => patch({ text, view: "answer", status: "" }));
    const out = await streamText(body, ctl.signal, (t) => { text = t; p.schedule(); });
    p.stop();
    if (text) patch({ text, view: "answer", status: "" });
    return out;
  }

  // Reads one of Claude's streams, calling onText with the text so far. Problems
  // are shown on the result; returns the whole text, or null when it failed.
  async function streamText(body: object, signal: AbortSignal, onText: (text: string) => void): Promise<string | null> {
    const r = await readStream(body, signal, onText);
    if (r.err) patch({ err: r.err });
    return r.text;
  }

  // Solve and Learn: opens the workspace and fills its blocks. The exercise (or the
  // topic) shows at once when Opti already has it. On the faster settings the other
  // parts are written by separate requests at the same time, each into its own block;
  // Thorough writes one answer, part by part.
  async function runSolve(s: Subject, o: { known: string; partPrompt: (k: PartKey) => string; wholePrompt: string; media: object; title: string; label: string; taskId: string | null }) {
    setLayout(defLayout); // every new solution opens in the default layout
    setWsOpen(true);
    let text: string | null;
    if (speed === "thorough") {
      text = await streamAnswer({ prompt: o.wholePrompt, ...o.media });
    } else {
      const ctl = new AbortController();
      ctlRef.current = ctl;
      const raw: Partial<Record<PartKey, string>> = o.known ? { exercise: o.known } : {};
      const want = PART_KEYS.filter((k) => !raw[k]);
      // A part shows once its heading line is complete, so it never lands in the wrong block.
      const joined = () => joinParts(Object.fromEntries(Object.entries(raw).filter(([k, t]) => k === "exercise" && o.known ? true : t!.includes("\n"))));
      const p = painter(() => patch({ text: joined(), view: "answer", status: "" }));
      patch({ text: joined(), view: "answer", writing: want });
      const effort = speed === "fastest" ? "low" : "medium";
      const outs = await Promise.all(want.map(async (k) => {
        const out = await streamText({ prompt: o.partPrompt(k), ...o.media, effort }, ctl.signal, (t) => { raw[k] = t; p.schedule(); });
        setRes((r) => (r ? { ...r, writing: r.writing.filter((x) => x !== k) } : r));
        return out;
      }));
      p.stop();
      for (const k of want) if (raw[k] && !raw[k]!.includes("\n")) raw[k] += "\n";
      text = joinParts(raw);
      patch({ text, view: "answer", status: "", writing: [] });
      if (outs.every((x) => x == null)) text = null;
    }
    if (text == null) return;
    saveResult({ subject: s.code, act: "solve", task: o.label, title: o.title, text, cards: null });
    lastSolve.current = { subject: s.code, task: o.label, taskId: o.taskId, text };
  }

  // Maths Solve: Claude answers with a Solve Map (JSON), drawn as a graph: one map per
  // exercise, written side by side. The maps are also kept as an ordinary Solve answer in
  // Markdown, for Copy and the Notebook.
  async function runMap(s: Subject, o: { jobs: { task: string; exercise: string; prompt: string; workPrompt: string; media: object }[]; title: string; label: string; taskId: string | null }) {
    setWsOpen(true);
    const many = o.jobs.length > 1;
    let slots: MapSlot[] = o.jobs.map((j) => ({ task: j.task, exercise: j.exercise, map: null }));
    patch({ maps: slots, view: "answer", status: many ? `Claude is building ${o.jobs.length} solve maps, one per exercise… this can take a minute or two.` : "Claude is solving the exercise and building the map… this can take a minute or two." });
    const ctl = new AbortController();
    ctlRef.current = ctl;
    const effort = speed === "fastest" ? "low" : speed === "thorough" ? "high" : "medium";
    const set = (i: number, x: Partial<MapSlot>) => {
      slots = slots.map((v, k) => (k === i ? { ...v, ...x } : v));
      patch({ maps: slots });
    };
    // Every step explained (Teorija / Sprendimas / Patikra): its own small request next
    // to each map, so neither waits for the other.
    const work = (job: (typeof o.jobs)[number], i: number) => (async () => {
      try {
        const r = await fetch("/api/claude/json", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "stepwork", prompt: job.workPrompt, ...job.media, effort }), signal: ctl.signal });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) return set(i, { work: null, workErr: claudeErr(j.code) });
        if (j.data?.error) return set(i, { work: null, workErr: String(j.data.error) });
        const w = cleanWork(j.data);
        set(i, w ? { work: w } : { work: null, workErr: "Claude couldn't write the step-by-step solution this time." });
      } catch (e) {
        if ((e as Error).name === "AbortError") throw e;
        set(i, { work: null, workErr: "Something went wrong with the step-by-step solution. Try again." });
      }
    })();
    await Promise.all(o.jobs.map(async (job, i) => {
      const steps = work(job, i);
      try {
        const r = await fetch("/api/claude/json", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "solvemap", prompt: job.prompt, ...job.media, effort }), signal: ctl.signal });
        if (r.status === 401) location.replace("/login");
        const j = await r.json().catch(() => ({}));
        if (!r.ok) return set(i, { err: claudeErr(j.code) });
        if (j.data?.error) return set(i, { err: String(j.data.error) });
        const map = cleanMap(j.data);
        set(i, map ? { map } : { err: "Claude couldn't build a map from this. Try a clearer photo, or name the exercise in the box." });
      } catch (e) {
        if ((e as Error).name === "AbortError") throw e;
        set(i, { err: "Something went wrong with this map. Try again." });
      } finally {
        await steps;
      }
    }));
    const done = slots.filter((x) => x.map);
    if (!done.length) return slots.some((x) => x.work) ? undefined : patch({ err: slots.find((x) => x.err)?.err || "No map this time." });
    const text = mapsToMd(slots);
    const title = many ? o.title : o.title + " · " + done[0].map!.title;
    patch({ text, title });
    saveResult({ subject: s.code, act: "solve", task: o.label, title, text, cards: null, map: done });
    lastSolve.current = { subject: s.code, task: o.label, taskId: o.taskId, text };
  }

  // Physics Solve: Claude answers with a textbook-style solution (JSON) and a diagram.
  // A big exercise is too much for one answer, so Opti first reads the material into its
  // separate exercises and their parts (Notion text it splits itself; photos and material
  // Claude reads quickly), then solves each exercise a few parts at a time, side by side,
  // each piece in its own tab. Also kept as an ordinary Solve answer in Markdown, for Copy
  // and the Notebook.
  async function runPhys(s: Subject, o: { jobs: PhysJob[]; title: string; label: string; taskId: string | null }) {
    setWsOpen(true);
    type Row = { job: number; slot: PhysSlot };
    let rows: Row[] = o.jobs.map((j, i) => ({ job: i, slot: { task: j.task, exercise: j.exercise, sol: null } }));
    const show = () => patch({ phys: rows.map((r) => r.slot) });
    patch({ phys: rows.map((r) => r.slot), view: "answer", status: "Reading the exercise and its parts…" });
    const ctl = new AbortController();
    ctlRef.current = ctl;
    const effort = speed === "fastest" ? "low" : speed === "thorough" ? "high" : "medium";
    const ask = async (kind: "physsplit" | "physsolve", prompt: string, media: object, section?: string) => {
      const r = await fetch("/api/claude/json", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, section, prompt, ...media, effort }), signal: ctl.signal });
      if (r.status === 401) location.replace("/login");
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new UiError(r.status === 504 ? "This took Claude too long. Try again, or switch Solve to Fastest in Settings." : claudeErr(j.code));
      if (j.data?.error) throw new UiError(String(j.data.error));
      return j.data as unknown;
    };
    const fail = (e: unknown, what: string) => {
      if ((e as Error).name === "AbortError") throw e;
      return e instanceof UiError ? e.message : `Something went wrong with ${what}. Try again.`;
    };

    // 1. Each job as its exercises, each exercise as pieces of a few parts.
    const pieces = await Promise.all(o.jobs.map(async (job) => {
      let exs: PhysExercise[] = [];
      if (job.local) exs = [job.local];
      else {
        try { exs = cleanSplit(await ask("physsplit", job.splitPrompt, job.media)); } catch (e) { fail(e, "reading the exercise"); }
      }
      // Couldn't read it apart: solve it whole, as before.
      // whole: the piece is a whole exercise, so one part means no parts at all.
      if (!exs.length) return [{ task: job.task, exercise: job.exercise, prompt: job.wholePrompt, whole: true }];
      const several = exs.length > 1;
      return exs.flatMap((ex) => {
        const chunks = chunkParts(ex.parts);
        const name = several && ex.label ? ex.label : job.task;
        return chunks.map((only) => ({
          task: chunks.length > 1 ? `${name} · ${only.map((p) => p.label.replace(/\)$/, "")).join(", ")}` : name,
          exercise: [ex.condition, ...only.map((p) => `${p.label} ${p.text}`)].filter(Boolean).join("\n\n"),
          prompt: physPartPrompt(s, job.content, job.note, ex, only) + job.extra,
          whole: !ex.parts.length,
        }));
      });
    }));
    rows = pieces.flatMap((list, i) => list.map((x) => ({ job: i, slot: { task: x.task, exercise: x.exercise, sol: null } })));
    const n = rows.length;
    patch({ phys: rows.map((r) => r.slot), status: n > 1 ? `Claude is solving ${n} pieces side by side… this can take a minute or two.` : "Claude is solving the exercise and drawing the diagram… this can take a minute or two." });

    // 2. Every piece solved at the same time.
    const prompts = pieces.flat().map((x) => x.prompt);
    const wholes = pieces.flat().map((x) => x.whole);
    await Promise.all(rows.map(async (row, i) => {
      let x: Partial<PhysSlot>;
      try {
        // Four smaller answers at once (example and formulas, quantities and solution, the
        // sketch, the graph), joined. Only the solution is needed; the rest show when they come.
        const secs = Object.entries(PHYS_SECTIONS);
        const got = await Promise.allSettled(secs.map(([sec, what]) => ask("physsolve", prompts[i] + physSectionLine(what), o.jobs[row.job].media, sec)));
        const work = got[secs.findIndex(([k]) => k === "work")];
        if (work.status === "rejected") throw work.reason;
        const raw = cleanPhys(joinSections(got.flatMap((g) => (g.status === "fulfilled" ? [g.value as Record<string, unknown>] : []))));
        const sol = raw && wholes[i] ? wholePhys(raw) : raw;
        x = sol ? { sol } : { err: "Claude couldn't solve this one. Try a clearer photo, or name the exercise in the box." };
      } catch (e) {
        x = { err: fail(e, "this part") };
      }
      rows = rows.map((r, k) => (k === i ? { ...r, slot: { ...r.slot, ...x } } : r));
      show();
    }));
    const slots = rows.map((r) => r.slot);
    const done = slots.filter((x) => x.sol);
    if (!done.length) return patch({ err: slots.find((x) => x.err)?.err || "No solution this time." });
    const text = physSlotsToMd(slots, s.lang !== "en");
    const title = slots.length > 1 ? o.title : o.title + " · " + done[0].sol!.title;
    patch({ text, title });
    saveResult({ subject: s.code, act: "solve", task: o.label, title, text, cards: null, phys: done });
    lastSolve.current = { subject: s.code, task: o.label, taskId: o.taskId, text };
  }

  // English tools: they work from the material box (and attached photos), not from Notion tasks.
  // `given` runs on a text Opti already has, e.g. Extract vocab on a reading it just wrote.
  async function runEnglish(act: "vocab" | "reading", given?: string) {
    if (busy) return;
    const s = subjectByCode("ENG")!;
    const mat = (given ?? material).trim();
    const pics = given != null || current !== "ENG" ? [] : photos;
    const n = given != null ? "" : note.trim();
    setOffer(null);
    setRunNo((n) => n + 1);
    setRes({ subject: s.code, act, title: s.code + " · " + TITLES[act], task: "", writing: [], view: null, text: "", cards: [], words: [], err: "", tnote: "", status: "" });
    if (!svc) return patch({ err: "Still connecting. Wait a few seconds and try again." });
    if (!svc.claude) return patch({ err: CLAUDE_COPY.no_key });
    if (act === "vocab" && !mat && !pics.length) return patch({ err: "Paste or drop some English material in the box first: a text, a .txt file or a photo of the page." });
    setBusy(true);
    scrollTo(resultRef.current, "start");
    const web = act === "reading" && !mat && !pics.length;
    const label = web ? "Random reading" : mat ? mat.replace(/\s+/g, " ").slice(0, 60) + (mat.length > 60 ? "…" : "") : "Material from photo";
    const media = { images: pics.map((p) => ({ data: p.data, mediaType: p.mediaType })) };
    try {
      patch({
        tnote: startTimer(s, act, label, []),
        status: web ? "Finding a real story on the web and writing your reading… this can take a minute or two." : act === "vocab" ? "Picking out the hard words…" : "Writing a reading like yours… this can take a minute.",
      });
      if (act === "reading") {
        const topic = READING_TOPICS[Math.floor(Math.random() * READING_TOPICS.length)];
        const text = await streamAnswer({ prompt: readingPrompt(mat, n, topic, pics.length > 0), ...media, web });
        if (text == null) return;
        const head = text.match(/^#\s+(.+)$/m)?.[1]?.trim();
        const title = s.code + " · " + TITLES.reading + (head ? " · " + head : "");
        patch({ title });
        saveResult({ subject: s.code, act, task: head || label, title, text, cards: null });
        return;
      }
      const ctl = new AbortController();
      ctlRef.current = ctl;
      const r = await fetch("/api/claude/json", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "vocab", prompt: vocabPrompt(mat, n), ...media }), signal: ctl.signal });
      if (r.status === 401) location.replace("/login");
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return patch({ err: claudeErr(j.code) });
      const words: VocabWord[] = (Array.isArray(j.data?.words) ? j.data.words : []).filter((w: VocabWord) => w && w.word && w.meaning);
      if (!words.length) return patch({ err: "Claude found no hard words in this. Try a longer or harder text." });
      const title = s.code + " · " + TITLES.vocab + (j.data.title ? " · " + j.data.title : "");
      patch({ title, words, view: "vocab", text: vocabText(words) });
      saveResult({ subject: s.code, act, task: j.data.title || label, title, text: null, cards: null, words });
    } catch (e) {
      if ((e as Error).name !== "AbortError") patch({ err: "Something went wrong. Try again." });
    } finally {
      patch({ status: "" });
      setBusy(false);
    }
  }

  // Turns the word list into flashcards on the spot (no second Claude call).
  function vocabToCards() {
    if (!res?.words.length) return;
    const cards: Card[] = res.words.map((w) => ({ q: `**${w.word}** *(${w.pos})*\n\n${w.example}`, a: `${w.meaning}\n\n**LT:** ${w.lt}` }));
    setCi(0);
    setShowAns(false);
    patch({ cards, view: "cards" });
    const topic = res.title.split(" · ").slice(2).join(" · ") || "word list";
    if (savedRef.current) saveResult({ ...savedRef.current, cards });
    const ntitle = "Vocab: " + topic;
    if (!hasNote("ENG", "cards", ntitle))
      setOffer({ note: { subject: "ENG", kind: "cards", title: ntitle, taskId: null, cards }, text: `Save these ${cards.length} vocab flashcards to your ENG Notebook in Notion?`, state: "ask" });
  }

  // Material dropped or pasted on the English tools box: text goes in, photos join Attached photos.
  async function takeMaterial(files: File[], text: string) {
    setPhotoErr("");
    const imgs = files.filter((f) => f.type.startsWith("image/"));
    const txts = files.filter((f) => f.type.startsWith("text/") || /\.(txt|md)$/i.test(f.name));
    const add = (t: string) => setMaterial((m) => ((m ? m + "\n\n" : "") + t).slice(0, MAX_MATERIAL));
    if (!files.length && text.trim()) add(text.trim());
    for (const f of txts) add((await f.text()).trim());
    if (imgs.length) await attachPhotos(imgs);
    if (files.length && !imgs.length && !txts.length) setPhotoErr("Opti reads photos and .txt files. For a PDF or Word file, copy the text and paste it into the box.");
  }

  // mat: material from the Add sheet, worked on instead of the Notion homework.
  async function runAction(act: Act, code = current, n = note.trim(), chosenIds = taskSel, known?: TaskRow[], mat?: { kind: MaterialKind; text: string; photos: Photo[] }) {
    if (act === "vocab" || act === "reading") return runEnglish(act);
    const s = code ? byCode(code) : null;
    if (busy || !s) return;
    const pics = mat ? mat.photos : code === current ? photos : [];
    setOffer(null);
    setRunNo((n) => n + 1);
    const explore = subjectMode(s) === "explore";
    setRes({ subject: s.code, act, title: s.code + " · " + (explore && act === "solve" ? "Lesson" : TITLES[act]), task: "", writing: [], view: null, text: "", cards: [], words: [], err: "", tnote: "", status: "" });
    if (!svc) return patch({ err: "Still connecting. Wait a few seconds and try again." });
    if (!svc.claude) return patch({ err: CLAUDE_COPY.no_key });
    if (!svc.notion) return patch({ err: "NOTION_TOKEN is missing. Add it to .env.local and restart the dev server." });
    if (explore && !n && !pics.length) return patch({ err: `Type what you want to learn about ${s.name} first, or attach a photo.` });
    setBusy(true);
    scrollTo(resultRef.current, "start");
    try {
      if (explore) return await runExplore(s, act, n, pics);
      // Which tasks to send: every ticked one (in Notion order), else the latest unfinished.
      // With a single task, Conspect and Flashcards also get the few tasks before it for context.
      const list = known ? known.filter((t) => t.subject === s.code) : subjTasks(s.code);
      const ticked = mat ? [] : list.filter((t) => chosenIds.includes(t.id)).slice(-MAX_TICK);
      const fallback = pics.length || mat ? null : defaultTask(list);
      const chosen = ticked.length ? ticked : fallback ? [fallback] : [];
      const task = chosen[0] || null;
      if (!task && !pics.length && !mat) {
        return patch({ err: `There's no ${s.code} homework in Notion yet. Use "Save homework from photo" below, or attach a photo of the task.` });
      }
      let content = "";
      let figures: string[] = [];
      let blocks: { id: string; title: string; md: string }[] = [];
      if (task) {
        patch({ status: `Reading ${chosen.length > 1 ? chosen.length + " " + s.code + " tasks" : s.code} from Notion…` });
        const at = list.indexOf(task);
        const ids = act === "solve" || chosen.length > 1 ? chosen.map((t) => t.id) : list.slice(Math.max(0, at - 4), at + 1).map((t) => t.id);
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
      const label = chosen.length > 1 ? `${chosen.length} tasks: ${chosen.map((t) => t.title).join(", ")}`.slice(0, 200) : task?.title || n || (mat ? mat.text.split("\n")[0].slice(0, 80) || MATERIAL_LABEL[mat.kind] : "Task from photo");
      const many = chosen.length > 1 && act === "solve";
      patch({ task: label, tnote: startTimer(s, act, label, chosen.map((t) => t.id)), status: many ? `Thinking… ${chosen.length} tasks can take a few minutes.` : "Thinking… this can take up to a minute." });
      const title = s.code + " · " + TITLES[act] + (many ? ` · ${chosen.length} tasks` : "");
      const extra = mat ? materialLine(mat.kind, mat.text, pics.length) : photoLine(pics.length ? (task ? "extra" : "attached") : figures.length ? "figures" : null);
      const media = { images: pics.map((p) => ({ data: p.data, mediaType: p.mediaType })), pagePhotos: figures };
      if (act === "solve" && usesPhys(s)) {
        // A physics solution per exercise, each sent only its own page and figures. Text from
        // Notion is split into its parts here; photos and material are read by Claude first.
        const job = (task: string, text: string, ctx: string, one: boolean, extra: string, m: typeof media): PhysJob => {
          const body = splitExercise(text.replace(/^##[^\n]*\n/, ""));
          const plain = !m.images.length && !mat;
          return {
            task, exercise: text, content: ctx, note: n, extra, media: m,
            local: plain && text.trim() ? { label: "", condition: body.condition, parts: body.parts } : null,
            splitPrompt: physSplitPrompt(s, ctx, n, one) + extra,
            wholePrompt: physSolvePrompt(s, ctx, n, one) + extra,
          };
        };
        const jobs = chosen.length > 1
          ? chosen.map((t) => {
              const b = blocks.find((x) => x.id === t.id)!;
              const own = figures.filter((id) => id === t.id);
              return job(t.title, b.md, b.md, true, photoLine(pics.length ? "extra" : own.length ? "figures" : null), { ...media, pagePhotos: own });
            })
          : [job(label, mat ? mat.text : content, content, !!task && !pics.length, extra, media)];
        await runPhys(s, { jobs, title, label, taskId: task?.id || null });
      } else if (act === "solve" && usesMap(s)) {
        // A map per exercise, each sent only its own page and figures.
        const prompt = solveMapPrompt;
        const jobs = chosen.length > 1
          ? chosen.map((t) => {
              const b = blocks.find((x) => x.id === t.id)!;
              const own = figures.filter((id) => id === t.id);
              const line = photoLine(pics.length ? "extra" : own.length ? "figures" : null);
              return { task: t.title, exercise: b.md, prompt: prompt(s, b.md, n, true) + line, workPrompt: stepWorkPrompt(s, b.md, n, true) + line, media: { ...media, pagePhotos: own } };
            })
          : [{ task: label, exercise: mat ? mat.text : content, prompt: prompt(s, content, n, !!task && !pics.length) + extra, workPrompt: stepWorkPrompt(s, content, n, !!task && !pics.length) + extra, media }];
        await runMap(s, { jobs, title, label, taskId: task?.id || null });
      } else if (act === "solve") {
        // The exercise is already in Notion: shown at once, no need to ask Claude for it.
        const known = task && !pics.length ? PART_HEAD.exercise + "\n" + content.replace(/^## /gm, "### ") : "";
        await runSolve(s, {
          known,
          partPrompt: (k) => solvePartPrompt(s, content, n, chosen.length, k) + extra,
          wholePrompt: solvePrompt(s, content, n, chosen.length) + extra,
          media, title, label, taskId: task?.id || null,
        });
      } else if (act === "conspect") {
        const text = await streamAnswer({ prompt: conspectPrompt(s, content, n) + extra, ...media });
        if (text == null) return;
        saveResult({ subject: s.code, act, task: label, title, text, cards: null });
        const [name] = await nameNotes([{ subject: s.code, md: text, title: label }], noteLang(s));
        if (!hasNote(s.code, "conspect", name || label))
          setOffer({ note: { subject: s.code, kind: "conspect", title: name || label, taskId: task?.id || null, md: text }, text: `Save this conspect${name ? ` on "${name}"` : ""} to your ${s.code} Notebook in Notion?`, state: "ask" });
      } else {
        await makeCards(s, cardsPrompt(s, content, n) + extra, media, title, label, task?.id || null);
      }
    } catch (e) {
      if (e instanceof UiError) patch({ err: e.message });
      else if ((e as Error).name !== "AbortError") patch({ err: "Something went wrong. Try again." });
    } finally {
      patch({ status: "" });
      setBusy(false);
    }
  }

  // Explore: no homework in Notion, just what the student asked (and any photos).
  async function runExplore(s: Subject, act: Act, ask: string, pics: Photo[]) {
    const label = ask ? ask.replace(/\s+/g, " ").slice(0, 120) : "From a photo";
    const title = s.code + " · " + (act === "solve" ? "Lesson" : TITLES[act]);
    const media = { images: pics.map((p) => ({ data: p.data, mediaType: p.mediaType })) };
    patch({ task: label, tnote: startTimer(s, act, label, []), status: act === "solve" ? "Writing your lesson… this can take up to a minute." : "Thinking… this can take up to a minute." });
    if (act === "cards") return makeCards(s, exploreCardsPrompt(s, ask), media, title, label, null);
    // The topic block is the student's own question, shown at once.
    if (act === "solve") return runSolve(s, { known: ask ? "**Topic**:\n" + ask : "", partPrompt: (k) => learnPartPrompt(s, ask, k), wholePrompt: learnPrompt(s, ask), media, title, label, taskId: null });
    const text = await streamAnswer({ prompt: exploreConspectPrompt(s, ask), ...media });
    if (text == null) return;
    saveResult({ subject: s.code, act, task: label, title, text, cards: null });
    if (!hasNote(s.code, "conspect", label))
      setOffer({ note: { subject: s.code, kind: "conspect", title: label, taskId: null, md: text }, text: `Save this conspect to your ${s.code} Notebook in Notion?`, state: "ask" });
  }

  // Flashcards from Claude's JSON answer, shown at once and offered to the Notebook.
  async function makeCards(s: Subject, prompt: string, media: object, title: string, label: string, taskId: string | null) {
    const ctl = new AbortController();
    ctlRef.current = ctl;
    const r = await fetch("/api/claude/json", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "cards", prompt, ...media }), signal: ctl.signal });
    if (r.status === 401) location.replace("/login");
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return patch({ err: claudeErr(j.code) });
    const cards: Card[] = (Array.isArray(j.data?.cards) ? j.data.cards : []).filter((c: Card) => c && c.q && c.a);
    if (!cards.length) return patch({ err: "Claude couldn't make cards from this. Name a topic in the box and try again." });
    const t = j.data.title ? title + " · " + j.data.title : title;
    setCi(0);
    setShowAns(false);
    patch({ title: t, cards, view: "cards", text: cards.map((c, i) => `${i + 1}. ${c.q}\n   ${c.a}`).join("\n") });
    saveResult({ subject: s.code, act: "cards", task: label, title: t, text: null, cards });
    const ntitle = j.data.title || label;
    if (!hasNote(s.code, "cards", ntitle))
      setOffer({ note: { subject: s.code, kind: "cards", title: ntitle, taskId, cards }, text: `Save these ${cards.length} flashcards to your ${s.code} Notebook in Notion?`, state: "ask" });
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
  // From the side sheet the subject is the one picked there, or "auto": Claude decides.
  async function scanHomework(input: { files?: FileList | null; photos?: Photo[]; text?: string; subject?: SubjectCode | null }, from: Scan["from"]) {
    const code = from === "panel" ? current : input.subject ?? null;
    const s = code ? byCode(code) || null : null;
    const pasted = (input.text || "").trim();
    if ((from === "panel" && !s) || (!input.files?.length && !input.photos?.length && !pasted)) return;
    const where = s ? s.code : null;
    setAdding(false);
    setFound(null);
    setScan({ from, subject: where, busy: true, text: "Getting it ready…", bad: false });
    try {
      if (!svc?.claude || !svc.notion) throw new UiError("Opti needs both keys in .env.local to read homework.");
      const imgs: Photo[] = (input.photos || []).slice(0, 6);
      for (const f of Array.from(input.files || []).slice(0, 6 - imgs.length)) imgs.push(await readPhoto(f));
      const what = (imgs.length ? (imgs.length === 1 ? "the photo" : imgs.length + " photos") : "") + (imgs.length && pasted ? " and your text" : pasted ? "your text" : "");
      setScan({ from, subject: where, busy: true, text: s ? `Claude is reading ${what} to find the exercises…` : `Claude is reading ${what}, working out the subject and finding the exercises…`, bad: false });
      const j = await getJson("/api/tasks/photo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "scan", subject: s ? s.code : "auto", images: imgs.map((p) => ({ data: p.data, mediaType: p.mediaType })), text: pasted }),
      });
      setScan(null);
      setPickErr("");
      setFound({ from, subject: (j.subject as SubjectCode | null) || null, exercises: j.exercises as FoundExercise[], images: imgs });
    } catch (e) {
      setScan({ from, subject: where, busy: false, text: e instanceof UiError ? e.message : photoError(e), bad: true });
    } finally {
      if (scanRef.current) scanRef.current.value = "";
    }
  }

  // The Add sheet: Solve on homework finds the exercises to tick first; everything else
  // works straight on the material, in the subject picked there or the one Claude names.
  async function addMaterial(input: AddInput) {
    if (input.act === "solve" && input.kind === "homework") return scanHomework(input, "side");
    setAdding(false);
    let code = input.subject;
    if (!code) {
      setScan({ from: "side", subject: null, busy: true, text: "Claude is working out the subject…", bad: false });
      try {
        const j = await getJson("/api/tasks/photo", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode: "subject", images: input.photos.map((p) => ({ data: p.data, mediaType: p.mediaType })), text: input.text }),
        });
        code = (j.subject as SubjectCode | null) || null;
      } catch (e) {
        return setScan({ from: "side", subject: null, busy: false, text: e instanceof UiError ? e.message : "Something went wrong. Try again.", bad: true });
      }
      if (!code || !byCode(code)) return setScan({ from: "side", subject: null, busy: false, text: "Opti couldn't tell the subject. Open Add again and pick one.", bad: true });
      setScan(null);
    }
    // Theory goes to the Notebook, where Claude writes it and the student checks it before it is saved.
    if (input.act === "theory") {
      const ts = byCode(code);
      if (ts && subjectMode(ts) !== mode) setModeState(subjectMode(ts));
      setTab("notes");
      return setTheoryIn({ ...input, subject: code });
    }
    setTab("subjects");
    setCurrent(code);
    setPhotos(input.photos);
    setPhotoErr("");
    setNote(input.note);
    setTaskSel([]);
    runAction(input.act as Act, code, input.note, [], undefined, { kind: input.kind, text: input.text, photos: input.photos });
  }

  // Step 2: the exercises go to Notion, the ticked ones as homework and the rest as extra
  // practice; "solve" starts Solve on the homework.
  async function savePicked(code: SubjectCode, out: FoundExercise[], homework: FoundExercise[], solve: boolean) {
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
          body: JSON.stringify({ mode: "save", subject: code, exercises: out, images: found.images.map((p) => ({ data: p.data, mediaType: p.mediaType })) }),
        });
        created = j.created as TaskRow[];
        promoted = (j.promoted as TaskRow[] | undefined) || [];
      }
      const all = (tasks || []).map((t) => promoted.find((x) => x.id === t.id) || t).concat(created);
      if (created.length || promoted.length) setTasks(all);
      // The tasks to open: every homework one, new or already in Notion.
      const same = (t: TaskRow, e: FoundExercise) => t.subject === code && t.exercise.trim().toLowerCase() === e.exercise.trim().toLowerCase() && (e.page == null || (t.page ?? null) === e.page);
      const ids = [...new Set(homework.map((e) => all.find((t) => same(t, e))?.id).filter((x): x is string => !!x))];
      setFound(null);
      setTab("subjects");
      if (code !== current) { setPhotos([]); setPhotoErr(""); }
      setCurrent(code);
      setNote("");
      setTaskSel(ids.slice(0, MAX_TICK));
      const hw = created.filter((t) => t.assigned).concat(promoted);
      const extra = created.filter((t) => !t.assigned);
      const text = [
        hw.length ? `Saved ${hw.length} homework ${hw.length === 1 ? "exercise" : "exercises"} to ${code}: ${hw.map((t) => t.exercise).join(", ")}.` : "",
        extra.length ? `${extra.length} more went to Extra practice.` : "",
      ].filter(Boolean).join(" ") || `Those are already in ${code} in Notion.`;
      setScan({ from: found.from, subject: code, busy: false, text, bad: false });
      if (solve && ids.length) runAction("solve", code, "", ids.slice(0, MAX_TICK), all);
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

  // Moves every task of a subject to Notion's trash.
  async function clearSubject(code: SubjectCode) {
    if (clearing) return;
    setClearing(true);
    setClearMsg(null);
    try {
      const j = await getJson("/api/tasks?subject=" + code, { method: "DELETE" });
      const gone = new Set(j.removed as string[]);
      setTasks((list) => list && list.filter((t) => !gone.has(t.id)));
      setTaskSel((s) => s.filter((id) => !gone.has(id)));
      // A running timer no longer points at tasks that are gone.
      const a = activeRef.current;
      if (a && (a.taskIds?.some((id) => gone.has(id)) || (a.taskId && gone.has(a.taskId)))) {
        const left = (a.taskIds || []).filter((id) => !gone.has(id));
        setActive({ ...a, taskIds: left, taskId: left[0] || null });
      }
      const n = gone.size;
      setClearMsg({ subject: code, bad: !!j.error, text: j.error || `Moved ${n} ${n === 1 ? "task" : "tasks"} to Notion's trash. You can restore them from there for 30 days.` });
    } catch (e) {
      setClearMsg({ subject: code, bad: true, text: (e as Error).message || "Deleting failed. Try again." });
    } finally {
      setClearing(false);
    }
  }

  // ---------- timer ----------
  function finishTimer(status: Session["status"]) {
    const a = activeRef.current;
    if (!a) return;
    const end = a.pausedAt || Date.now();
    setActive(null);
    const ids = a.taskIds?.length ? a.taskIds : a.taskId ? [a.taskId] : [];
    setSessions((cur) => cur.concat({ id: newId(), subject: a.subject, act: a.act, task: a.task || "", start: a.start, end, ms: elapsed(a), status, day: dayKey(a.start), ...(ids.length ? { taskIds: ids } : {}), ...(a.testId ? { testId: a.testId } : {}) }));
    // Solve tasks carry their result into Notion's Status column.
    if (ids.length && a.act === "solve") {
      const st: TaskStatus = status === "done" ? "Done" : "Not finished";
      setTasks((list) => list && list.map((t) => (ids.includes(t.id) ? { ...t, status: st } : t)));
      for (const id of ids)
        getJson("/api/tasks/" + id, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: st }) }).catch(() =>
          setTasksErr("Couldn't update a task's status in Notion. Change it there by hand."),
        );
    }
    const ls = lastSolve.current;
    if (status === "done" && a.act === "solve" && ls && ls.subject === a.subject) {
      const md = extractTheory(ls.text);
      const rows = ids.map((id) => tasks?.find((t) => t.id === id)).filter((t): t is TaskRow => !!t);
      const ref = exerciseRef(rows);
      const s = byCode(a.subject);
      // The Notebook names the theory, never the page and exercise it came from.
      (async () => {
        const [title] = await nameNotes([{ subject: a.subject, md: md || ls.text, title: rows.length === 1 ? rows[0].title : ls.task }], s ? noteLang(s) : "lt");
        const name = (title || (rows.length === 1 ? rows[0].title : "") || ls.task).slice(0, 120);
        if (!notes?.some((x) => x.kind === "solution" && !!ls.taskId && x.taskId === ls.taskId)) keepSolution({ subject: a.subject, kind: "solution", title: name, taskId: ls.taskId, md: ls.text.slice(0, 60000) });
        if (md && !hasNote(a.subject, "formulas", name))
          setOffer({ note: { subject: a.subject, kind: "formulas", title: name, taskId: ls.taskId, md }, text: `Nice work. Save the key formulas and rules of "${name}"${ref ? ` (from ${ref})` : ""} to your ${a.subject} Notebook?`, state: "ask" });
      })();
    }
  }

  // A finished solution is saved quietly, linked to its task, so tests on the Revise tab can use it.
  function keepSolution(note: { subject: SubjectCode; kind: "solution"; title: string; taskId: string | null; md: string }) {
    getJson("/api/notes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(note) })
      .then((j) => setNotes((cur) => [j.note as NoteRow, ...(cur || [])]))
      .catch(() => {});
  }

  // Revise tab: studying for a test times it like any task.
  function studyFor(t: TestRow) {
    const s = byCode(t.subject);
    if (!s) return "This test's subject is gone.";
    return startTimer(s, "review", t.name, t.taskIds, t.id) || "";
  }
  // Revise tab: the unfinished tasks of a test, ticked on the Subjects tab, ready for Solve.
  function openTasks(code: SubjectCode, ids: string[]) {
    setTab("subjects");
    if (code !== current) { setPhotos([]); setPhotoErr(""); }
    setCurrent(code);
    setTaskSel(ids.slice(0, MAX_TICK));
    setNote("");
    scrollTo(panelRef.current, "start");
  }

  function showTask() {
    setTab("subjects");
    const a = activeRef.current;
    const as = a ? findSubject(subjects, a.subject) : null;
    if (as && subjectMode(as) !== mode) setModeState(subjectMode(as));
    const r = savedRef.current && a && savedRef.current.subject === a.subject ? savedRef.current : null;
    if (res && a && res.subject === a.subject && (res.text || res.cards.length)) {
      if (res.act === "solve") setWsOpen(true);
      return scrollTo(resultRef.current, "start");
    }
    if (restoreResult(r, true)) { if (r!.act === "solve") setWsOpen(true); }
    else if (a) { setCurrent(a.subject); scrollTo(panelRef.current, "start"); }
  }

  // ---------- notebook ----------
  const hasNote = (code: SubjectCode, kind: NoteRow["kind"], title: string) => !!notes?.some((x) => x.subject === code && x.kind === kind && x.title === title);

  async function acceptOffer() {
    if (!offer || offer.state === "saving" || offer.state === "saved") return;
    const o = offer.note;
    setOffer({ ...offer, state: "saving", text: "Saving to Notion…" });
    try {
      const j = await getJson("/api/notes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...o, title: o.title.slice(0, 120) }) });
      setNotes((cur) => [j.note as NoteRow, ...(cur || [])]);
      setOffer({ ...offer, state: "saved", text: `Saved to the ${o.subject} Notebook in Notion.` });
    } catch (e) {
      setOffer({ ...offer, state: "failed", text: (e as Error).message || "Saving failed. Try again." });
    }
  }

  async function deleteNote(id: string) {
    await getJson("/api/notes/" + id, { method: "DELETE" });
    setNotes((c) => (c || []).filter((x) => x.id !== id));
  }

  // ---------- dashboard ----------
  // Opens a subject on the Subjects tab, ready to work on.
  function openSubject(code: SubjectCode, ask = "") {
    setTab("subjects");
    if (code !== current) { setTaskSel([]); setPhotos([]); setPhotoErr(""); }
    setCurrent(code);
    setNote(ask);
    scrollTo(panelRef.current, "start");
  }
  function startFromHome(code: SubjectCode, taskIds: string[], act: Act = "solve", ask = "") {
    setTab("subjects");
    if (code !== current) setPhotos([]);
    setCurrent(code);
    setTaskSel(taskIds);
    setNote(ask);
    runAction(act, code, ask, taskIds);
  }
  function newSubject(name = "") {
    setNewName(name);
    setEditing("new");
  }
  function showLast() {
    setTab("subjects");
    if (res && (res.text || res.cards.length || res.words.length)) {
      if (res.act === "solve") setWsOpen(true);
      return scrollTo(resultRef.current, "start");
    }
    if (restoreResult(savedRef.current, true) && savedRef.current?.act === "solve") setWsOpen(true);
  }

  // ---------- settings ----------
  async function wipeNotion() {
    const j = await getJson("/api/wipe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm: "DELETE" }) });
    const r = j.removed as { tasks: number; notes: number; subjects: number; tests?: number; events?: number };
    setTaskSel([]);
    setOpenTest(null);
    await Promise.all([loadTasks(), loadNotes(), loadSubjects(), loadTests(), loadEvents()]);
    const words = `Moved ${r.tasks} ${r.tasks === 1 ? "task" : "tasks"}, ${r.notes} ${r.notes === 1 ? "note" : "notes"}, ${r.subjects} own ${r.subjects === 1 ? "subject" : "subjects"}, ${r.tests || 0} ${r.tests === 1 ? "test" : "tests"} and ${r.events || 0} ${r.events === 1 ? "event" : "events"} to Notion's trash. You can restore them there for 30 days.`;
    return j.error ? `${j.error} ${words}` : words;
  }
  function clearDevice() {
    setSessions([]);
    setActive(null);
    savedRef.current = null;
    lastSolve.current = null;
    lsSet(KEYS.result, null);
    setRes(null);
    setWsOpen(false);
    unpin();
  }

  // ---------- render ----------
  const TABS = tabsFor(mode);
  const explore = mode === "explore";
  const info = modeInfo(mode);
  const cur = current && inMode(current) ? byCode(current) || null : null;
  const lastRes = res && inMode(res.subject) ? res : null; // an answer from the other mode stays there
  const tileStatus = (s: Subject) => {
    if (subjectMode(s) === "explore") {
      const mine = sessions.filter((x) => x.subject === s.code);
      const last = mine.reduce((t, x) => Math.max(t, x.start), 0);
      return { text: last ? `${mine.length} ${mine.length === 1 ? "session" : "sessions"} · last ${new Date(last).toLocaleDateString(undefined, { month: "short", day: "numeric" })}` : "Not started yet", empty: !last };
    }
    if (svc && !svc.notion) return { text: "Notion not available", empty: true };
    if (!tasks) return { text: "Loading…", empty: false };
    const list = subjTasks(s.code).filter((t) => t.assigned); // extra practice never counts
    if (!list.length) return { text: "No homework yet", empty: true };
    const open = list.filter((t) => t.status !== "Done").length;
    return { text: `${list.length} ${list.length === 1 ? "task" : "tasks"} · ${open ? open + " to do" : "all done"}`, empty: false };
  };
  const notionLoading = !!svc?.notion && !tasks;
  const card = res?.cards[ci];
  const curTasks = cur ? subjTasks(cur.code) : [];
  const auto = defaultTask(curTasks);
  const nTick = taskSel.filter((id) => curTasks.some((t) => t.id === id)).length;
  const curHw = curTasks.filter((t) => t.assigned);
  const curExtra = curTasks.filter((t) => !t.assigned);
  // Solve is the one big button; the other features sit right under it.
  const curMore = cur ? FEATURES.filter((f) => f.key !== "solve" && cur.features.includes(f.key)) : [];
  const featureBtn = (key: Feature, hero?: boolean) => {
    const fi = featureInfo(key, mode);
    return <button key={key} className={"act" + (hero ? " hero" : "")} type="button" disabled={busy || (explore && !note.trim() && !photos.length)} onClick={() => runAction(key)}>{hero && <span className="tag">Main feature</span>}<b>{fi.name}{hero && <span className="go" aria-hidden="true">→</span>}</b><small>{fi.desc}</small></button>;
  };
  const openIds = curHw.filter((t) => t.status !== "Done").map((t) => t.id).slice(-MAX_TICK);
  const tickNote = nTick
    ? `${nTick} ticked. Solve works through ${nTick === 1 ? "it" : "all of them"} in one answer.`
    : photos.length ? "None ticked: Opti uses the task in the attached photo." : auto ? `None ticked: Opti uses the latest unfinished, ${auto.title}.` : "";
  const toggleTask = (id: string) => setTaskSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= MAX_TICK ? s : s.concat(id)));
  // One task in the Subjects tab's list: tick it to work on it, or move it between homework and extra practice.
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

  // Arrow keys move between the rail's tabs (up and down on the rail, left and right on a phone's bar).
  function onTabsKey(e: React.KeyboardEvent) {
    const step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const i = TABS.findIndex(([k]) => k === tab);
    const j = (i + step + TABS.length) % TABS.length;
    goTab(TABS[j][0]);
    tabsRef.current?.querySelectorAll<HTMLButtonElement>(".railtab")[j]?.focus();
  }

  // The pinned panel's title: the subject and the task being solved.
  const pinTitle = (r: Result) => r.subject + " · " + (r.task || "Exercise");

  async function copy() {
    try { await navigator.clipboard.writeText(res?.text || ""); setCopyLbl("Copied"); }
    catch { setCopyLbl("Copy failed"); }
    setTimeout(() => setCopyLbl("Copy"), 1500);
  }

  return (
    <div className="wrap">
      <DevLog notionOk={!svc || svc.notion} />
      <nav className="siderail" aria-label="Opti">
        <div className="railtabs" role="tablist" aria-label="Dashboard" aria-orientation="vertical" ref={tabsRef} onKeyDown={onTabsKey}>
          {TABS.map(([k, id, label]) => [
            <button key={k} className="railtab" role="tab" id={id} aria-selected={tab === k} tabIndex={tab === k ? 0 : -1} type="button" onClick={() => goTab(k)}>
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{TAB_ICON[k]}</svg>
              <span>{label}</span>
            </button>,
            // Revise's parts sit right under it on the rail (School only; Explore's Revise is just flashcards).
            k === "revise" && !explore ? (
              <div key="revsubs" className="railsubs" role="group" aria-label="Revise">
                {REV_SUBS.map(([v, l, icon]) => (
                  <button key={v} type="button" className="railsub" aria-current={tab === "revise" && revView === v ? "page" : undefined} onClick={() => goTab(v)}>
                    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{icon}</svg>
                    <span>{l}</span>
                  </button>
                ))}
              </div>
            ) : null,
          ])}
        </div>
        {explore ? (
          <button className="sidecam" type="button" disabled={!!svc && !svc.notion} onClick={() => newSubject()} title="New topic" aria-label="New topic: something you want to learn">
            <span className="ring">
              <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
            </span>
            <span className="lab">Topic</span>
          </button>
        ) : (
          <button className="sidecam" type="button" disabled={!!scan?.busy} onClick={() => openAdd()} title="Add material" aria-label="Add material: homework, a study book page or text. Solve it, make a conspect or flashcards.">
            <span className="ring">
              {scan?.busy && scan.from === "side" ? <span className="spin" aria-hidden="true" /> : (
                <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
              )}
            </span>
            <span className="lab">{scan?.busy && scan.from === "side" ? "Reading…" : "Add"}</span>
          </button>
        )}
      </nav>
      {scan && scan.from === "side" && (
        <div className={"sidetoast msg " + (scan.bad ? "bad" : scan.busy ? "" : "ok")} role="status">
          {scan.busy && <span className="spin" aria-hidden="true" />}
          <span>{scan.text}</span>
          {!scan.busy && <button type="button" className="x" aria-label="Close" onClick={() => setScan(null)}>×</button>}
        </div>
      )}

      <header className="top">
        <div className="brand"><div className="logo" aria-hidden="true">O</div><b>Opti</b></div>
        <div className="modesw" role="radiogroup" aria-label="Mode">
          {MODES.map((m) => (
            <button key={m.key} type="button" role="radio" aria-checked={mode === m.key} onClick={() => setMode(m.key)}>
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                {m.key === "school"
                  ? <><path d="M2.5 9 12 4.5 21.5 9 12 13.5z" /><path d="M6.5 11v4.5c1.5 1.5 3.4 2.2 5.5 2.2s4-.7 5.5-2.2V11M21.5 9v5" /></>
                  : <><circle cx="12" cy="12" r="8.5" /><path d="m15.5 8.5-2 5-5 2 2-5z" /></>}
              </svg>
              <span><b>{m.name}</b><small>{m.desc}</small></span>
            </button>
          ))}
        </div>
        <button type="button" className="hdrset" aria-label="Settings" aria-pressed={tab === "settings"} onClick={() => setTab("settings")}>
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{GEAR}</svg>
        </button>
        <div className="chips">
          <span className="chip"><span className={"dot" + (svc ? (svc.claude ? " ok" : " bad") : "")} />{!svc ? "Connecting to Claude…" : svc.claude ? "Claude ready" : "Claude key missing"}</span>
          <span className="chip"><span className={"dot" + (!svc || notionLoading ? "" : svc.notion && !tasksErr ? " ok" : " bad")} />{!svc ? "Connecting to Notion…" : !svc.notion ? "Notion token missing" : notionLoading ? "Reading OPTI…" : tasksErr ? "Notion problem" : "Notion · OPTI"}</span>
        </div>
      </header>


      {active && (
        <div className="timer" role="region" aria-label="Running timer">
          <div className="who">
            <span className="swatch" style={{ background: subjectColor(subjects, active.subject) }} />
            <span><b>{active.subject} · {ACT_NAME[active.act] || "Study"}</b><br /><span>{active.task || "Latest task"}</span></span>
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

      {offer && (
        <div className="offer" role="status">
          <span>{offer.text}</span>
          <div className="actions">
            {(offer.state === "ask" || offer.state === "failed") && <button className="btn sm" type="button" onClick={acceptOffer}>{offer.state === "failed" ? "Try again" : "Save to Notebook"}</button>}
            {offer.state !== "saving" && <button className="btn ghost sm" type="button" onClick={() => setOffer(null)}>{offer.state === "saved" ? "Close" : "No thanks"}</button>}
          </div>
        </div>
      )}

      {svc && (!svc.claude || !svc.notion) && <div className="msg warn" role="status">{SETUP_MSG}</div>}
      {tasksErr && <div className="msg bad" role="alert">{tasksErr}</div>}

      {tab === "home" && (
        <Dashboard
          mode={mode}
          subjects={modeSubjects}
          tasks={tasks && tasks.filter((t) => inMode(t.subject) && t.assigned)}
          notionOk={!svc || svc.notion}
          sessions={sessions.filter((x) => inMode(x.subject))}
          notes={notes && notes.filter((x) => inMode(x.subject))}
          noteKinds={KIND_LABEL}
          last={lastRes && (lastRes.text || lastRes.cards.length) ? { title: lastRes.title + (lastRes.task ? " · " + lastRes.task : ""), subject: lastRes.subject } : savedRef.current && inMode(savedRef.current.subject) ? { title: savedRef.current.title + (savedRef.current.task ? " · " + savedRef.current.task : ""), subject: savedRef.current.subject } : null}
          busy={busy}
          newCards={tab === "home" ? (loadCache() || []).filter((c) => !c.suspended && c.state === "new").length : 0}
          onTab={goTab}
          onCalendar={(day) => { setTtOpen(false); goTab("timetable"); setCalDay(day); }}
          onOpen={(c) => openSubject(c)}
          onLearn={(c, ask, act) => startFromHome(c, [], act, ask)}
          onAsk={(c, ask) => openSubject(c, ask)}
          onNew={newSubject}
          onShowLast={showLast}
          tests={explore ? [] : (tests || []).filter((t) => inMode(t.subject))}
          events={explore ? [] : events || []}
          onOpenTest={openTestTab}
        />
      )}

      {tab === "subjects" && (
        <section id="paneSubjects" role="tabpanel" aria-labelledby="tabSubjects" style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div>
            <h1>{info.things}</h1>
            <p className="note">{explore ? "Topics you're learning on your own. Pick one and ask Opti to teach you anything about it." : "Pick a subject to see its homework, solve it, or make a conspect or flashcards."}</p>
          </div>

          <div className="subjects" aria-label={info.things}>
            {modeSubjects.map((s) => {
              const st = tileStatus(s);
              return (
                <button className="subj" type="button" key={s.code} aria-pressed={current === s.code} onClick={() => pick(s.code)} style={{ "--subj": s.color } as React.CSSProperties}>
                  <span className="code">{s.code}</span>
                  <span className="name">{s.name}</span>
                  <span className={"st" + (st.empty ? " empty" : "")}>{st.text}</span>
                </button>
              );
            })}
            <button className="subj addsubj" type="button" disabled={!!svc && !svc.notion} onClick={() => newSubject()}>
              <span className="plus" aria-hidden="true">+</span>
              <span className="name">New {info.thing}</span>
              <span className="st">{svc && !svc.notion ? "Needs Notion" : explore ? "Anything you want to learn" : "Name, kind and features"}</span>
            </button>
          </div>

          {cur && (
            <div className="card" ref={panelRef}>
              <div className="outhead">
                <div>
                  <h1>{cur.code} · {cur.name}</h1>
                  <p className="note">{tileStatus(cur).text}</p>
                </div>
                {cur.id && <button className="btn ghost sm" type="button" onClick={() => setEditing(cur)}>Edit {info.thing}</button>}
              </div>

              {!explore && (() => {
                const t = (tests || []).filter((x) => x.subject === cur.code && isUpcoming(x))[0];
                return t && (
                  <button type="button" className="resume" onClick={() => openTestTab(t.id)}>
                    <span className="swatch" style={{ background: cur.color }} />
                    <span className="txt"><small>Test coming up · {whenText(daysUntilOf(t))}</small><b>{t.name}</b></span>
                    <span className="go" aria-hidden="true">→</span>
                  </button>
                );
              })()}

              {explore ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <label className="lbl" htmlFor="note">What do you want to learn about {cur.name}?</label>
                  <textarea
                    className="field area"
                    id="note"
                    rows={3}
                    style={{ minHeight: 96 }}
                    placeholder="Ask anything: a concept, a skill, a question you've been wondering about. Add how deep you want to go."
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && cur.features.includes("solve")) { e.preventDefault(); runAction("solve"); } }}
                  />
                  {(() => {
                    const past = [...new Set(sessions.filter((x) => x.subject === cur.code && x.task).sort((a, b) => b.start - a.start).map((x) => x.task))].slice(0, 6);
                    return past.length > 0 && (
                      <div className="ideas"><span className="note">Learned before:</span>{past.map((t) => <button key={t} type="button" className="fchip" onClick={() => setNote(t)}>{t.length > 48 ? t.slice(0, 48) + "…" : t}</button>)}</div>
                    );
                  })()}
                </div>
              ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <div className="outhead">
                  <span className="lbl" id="taskLbl">Tasks <span style={{ color: "var(--muted)", fontWeight: 400 }}>(tick one or more, up to {MAX_TICK})</span></span>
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
                {curTasks.length > 0 && (
                  <button className="linkbtn danger" type="button" style={{ alignSelf: "flex-start" }} disabled={clearing || busy} onClick={() => (clearArmed ? clearSubject(cur.code) : armClear())}>
                    {clearing ? "Deleting…" : clearArmed ? `Tap again to delete all ${curTasks.length} ${cur.code} tasks` : `Delete all ${cur.code} tasks`}
                  </button>
                )}
                {clearMsg && clearMsg.subject === cur.code && <div className={"msg " + (clearMsg.bad ? "bad" : "ok")} role="status">{clearMsg.text}</div>}
              </div>
              )}

              {cur.features.includes("solve") && featureBtn("solve", true)}

              {(curMore.length > 0 || poemsOn(cur)) && (
                <div className={"acts" + ((curMore.length + (poemsOn(cur) ? 1 : 0)) % 2 ? "" : " two")}>
                  {curMore.map((f) => featureBtn(f.key))}
                  {poemsOn(cur) && <button className="act" type="button" onClick={() => setPoemAdd(cur.code)}><b>Poem</b><small>Add a poem (eilėraštis) from text or a photo, then learn it by heart stanza by stanza</small></button>}
                </div>
              )}
              {poemsOn(cur) && <button className="linkbtn" type="button" style={{ alignSelf: "flex-start" }} onClick={() => goTab("poems")}>Open my poems</button>}

              {cur.code === "ENG" && (
                <div
                  className={"engtools" + (dragOn ? " drag" : "")}
                  onDragOver={(e) => { e.preventDefault(); setDragOn(true); }}
                  onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOn(false); }}
                  onDrop={(e) => { e.preventDefault(); setDragOn(false); takeMaterial(Array.from(e.dataTransfer.files || []), e.dataTransfer.getData("text/plain")); }}
                >
                  <div>
                    <h3>English tools</h3>
                    <p className="note">Paste English material below, or drop a page photo or a .txt file on this box. Photos also count from Attached photos.</p>
                  </div>
                  <textarea
                    className="field area"
                    aria-label="English material"
                    placeholder="Paste a text, article or exam reading here…"
                    value={material}
                    maxLength={MAX_MATERIAL}
                    onChange={(e) => setMaterial(e.target.value)}
                    onPaste={(e) => {
                      const imgs = Array.from(e.clipboardData.files || []).filter((f) => f.type.startsWith("image/"));
                      if (imgs.length) { e.preventDefault(); takeMaterial(imgs, ""); }
                    }}
                  />
                  {(material || photos.length > 0) && (
                    <p className="note">
                      Using {material ? `${material.trim().split(/\s+/).length} words of text` : ""}{material && photos.length ? " and " : ""}{photos.length ? `${photos.length} ${photos.length === 1 ? "photo" : "photos"}` : ""}.{" "}
                      {material && <button className="linkbtn" type="button" onClick={() => setMaterial("")}>Clear text</button>}
                    </p>
                  )}
                  <div className="acts two">
                    <button className="act" type="button" disabled={busy} onClick={() => runEnglish("vocab")}><b>Extract vocab</b><small>The hard words in your material with meanings, Lithuanian translations and examples. Then make flashcards.</small></button>
                    <button className="act" type="button" disabled={busy} onClick={() => runEnglish("reading")}>
                      <b>Custom reading</b>
                      <small>{material.trim() || photos.length ? "A new reading like your material, with tasks and answers" : "No material: a reading about a real story from the web, with tasks and answers"}</small>
                    </button>
                  </div>
                </div>
              )}

              {!explore && <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <label className="lbl" htmlFor="note">Anything to add? <span style={{ color: "var(--muted)", fontWeight: 400 }}>(optional, e.g. &quot;only part b&quot; or &quot;explain simpler&quot;)</span></label>
                <input className="field" id="note" type="text" autoComplete="off" value={note} onChange={(e) => setNote(e.target.value)} />
              </div>}

              <div className="photos">
                <input ref={attachRef} type="file" accept="image/*" multiple hidden onChange={(e) => attachPhotos(e.target.files)} />
                <input ref={scanRef} type="file" accept="image/*" multiple hidden onChange={(e) => scanHomework({ files: e.target.files }, "panel")} />
                <div className="photobtns">
                  <button className="btn ghost sm" type="button" disabled={busy || !!scan?.busy || photos.length >= 6} onClick={() => attachRef.current?.click()}>Attach photo</button>
                  {!explore && <button className="btn ghost sm" type="button" disabled={!!scan?.busy} onClick={() => scanRef.current?.click()}>{scan?.busy ? "Saving…" : "Save homework from photo"}</button>}
                </div>
                <p className="note">{explore ? "Attach a photo of something you want explained, like a page, a diagram or your notes." : <>Attach a photo to Solve, make a Conspect or make Flashcards straight from it. Save homework from photo reads the exercises and adds them to {cur.code} in Notion.</>}</p>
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
                {scan && scan.from === "panel" && (scan.subject === cur.code || scan.subject == null) && (
                  <div className={"msg " + (scan.bad ? "bad" : scan.busy ? "" : "ok")} role="status">
                    {scan.busy && <span className="spin" aria-hidden="true" />} {scan.text}
                  </div>
                )}
              </div>
            </div>
          )}

          {res && inMode(res.subject) && (
            <div className="card" ref={resultRef} aria-live="polite">
              <div className="outhead">
                <h1>{res.title}</h1>
                <div className="actions">
                  {!busy && res.view === "vocab" && <button className="btn sm" type="button" onClick={vocabToCards}>Make flashcards</button>}
                  {!busy && res.view === "cards" && res.cards.length > 0 && <button className="btn sm" type="button" onClick={() => setToDeck(true)}>Add to deck</button>}
                  {!busy && res.view === "cards" && res.words.length > 0 && <button className="btn ghost sm" type="button" onClick={() => patch({ view: "vocab" })}>Word list</button>}
                  {!busy && res.act === "reading" && res.view === "answer" && res.text && (
                    <button className="btn ghost sm" type="button" onClick={() => runEnglish("vocab", res.text.split(/\n##\s+Tasks/i)[0])}>Extract vocab from this</button>
                  )}
                  {!busy && res.text && <button className="btn ghost sm" type="button" onClick={copy}>{copyLbl}</button>}
                  {busy && <button className="btn ghost sm" type="button" onClick={() => ctlRef.current?.abort()}>Stop</button>}
                </div>
              </div>
              {res.status && <div className="status"><span className="spin" aria-hidden="true" /><span>{res.status}</span></div>}
              {res.err && <div className="msg bad" role="alert">{res.err}</div>}
              {res.tnote && <div className="msg warn" role="status">{res.tnote}</div>}
              {res.act === "solve" && res.maps !== undefined ? (
                <div className="wsopen">
                  <p className="note">{mapNote(res.maps, busy)}</p>
                  <button className="btn" type="button" onClick={() => setWsOpen(true)}>Open map</button>
                </div>
              ) : res.act === "solve" && res.phys !== undefined ? (
                <div className="wsopen">
                  <p className="note">{physNote(res.phys, busy)}</p>
                  <button className="btn" type="button" onClick={() => setWsOpen(true)}>Open solution</button>
                </div>
              ) : res.act === "solve" && (res.view === "answer" || busy) ? (
                <div className="wsopen">
                  <p className="note">{busy ? `Writing in the ${explore ? "lesson" : "solution"} window…` : `Your ${explore ? "lesson" : "solution"} is ready, split into ${(splitSolve(res.text) ? PART_KEYS.filter((k) => splitSolve(res.text)![k]).length : 1)} blocks.`}</p>
                  <button className="btn" type="button" onClick={() => setWsOpen(true)}>Open {explore ? "lesson" : "solution"}</button>
                </div>
              ) : res.view === "answer" && <Prose text={res.text} />}
              {res.view === "vocab" && (
                <ol className="vlist">
                  {res.words.map((w, i) => (
                    <li key={i}>
                      <div className="vw"><b>{w.word}</b> <span className="pos">{w.pos}</span></div>
                      <div>{w.meaning}</div>
                      <div className="vlt">LT: {w.lt}</div>
                      <div className="vex">{w.example}</div>
                    </li>
                  ))}
                </ol>
              )}
              {res.view === "cards" && card && (
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <div className="fc">
                    <div className={"lab" + (showAns ? " ans" : "")}>{showAns ? "Answer" : "Question"}</div>
                    <Prose text={showAns ? card.a : card.q} />
                  </div>
                  <div className="fcrow">
                    <button className="btn ghost" type="button" disabled={ci === 0} onClick={() => { setCi(ci - 1); setShowAns(false); }}>Previous</button>
                    <span className="count">{ci + 1} / {res.cards.length}</span>
                    <div className="actions">
                      <button className="btn" type="button" onClick={() => setShowAns(!showAns)}>{showAns ? "Show question" : "Show answer"}</button>
                      <button className="btn ghost" type="button" disabled={ci === res.cards.length - 1} onClick={() => { setCi(ci + 1); setShowAns(false); }}>Next</button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { setShot(Array.from(e.target.files || [])); e.target.value = ""; }} />
      {adding && <AddHomework subjects={adding === "notes" ? modeSubjects : schoolSubjects} shot={shot} theory={adding === "notes"} onSubmit={addMaterial} onClose={closeAdd} />}
      {found && <PhotoTasks pick={found} subjects={schoolSubjects} saving={pickSaving} err={pickErr} onSave={savePicked} onClose={() => { if (!pickSaving) setFound(null); }} />}

      {editing && (
        <SubjectEditor
          subject={editing === "new" ? null : editing}
          subjects={subjects}
          mode={mode}
          startName={editing === "new" ? newName : ""}
          onClose={closeEditor}
          onSaved={(s) => {
            const next = custom.some((c) => c.id === s.id) ? custom.map((c) => (c.id === s.id ? s : c)) : custom.concat(s);
            setCustom(next);
            lsSet(KEYS.subjects, next);
            setEditing(null);
            if (subjectMode(s) !== mode) setModeState(subjectMode(s));
            openSubject(s.code);
          }}
          onDeleted={(s) => {
            const next = custom.filter((c) => c.id !== s.id);
            setCustom(next);
            lsSet(KEYS.subjects, next);
            setEditing(null);
            if (current === s.code) setCurrent(null);
          }}
        />
      )}
      {wsOpen && res && res.act === "solve" && res.maps !== undefined && inMode(res.subject) && (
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
          tutor={tutorFor(res.subject)}
          timer={active && active.subject === res.subject ? {
            time: clock(elapsed(active)),
            running: !active.pausedAt,
            onToggle: toggleTimer,
            onFinish: (done) => { finishTimer(done ? "done" : "notdone"); closeWs(); },
          } : null}
        />
      )}
      {wsOpen && res && res.act === "solve" && res.phys !== undefined && inMode(res.subject) && (
        <PhysSolve
          key={runNo}
          title={res.title}
          task={res.task}
          slots={res.phys}
          lang={byCode(res.subject)?.lang || "lt"}
          streaming={busy}
          status={res.status}
          err={res.err}
          tnote={res.tnote}
          onPin={(md) => movePin(newPin(pinTitle(res), md, pin), true)}
          onCopy={copy}
          copyLbl={copyLbl}
          onStop={() => ctlRef.current?.abort()}
          onClose={closeWs}
          tutor={tutorFor(res.subject)}
          timer={active && active.subject === res.subject ? {
            time: clock(elapsed(active)),
            running: !active.pausedAt,
            onToggle: toggleTimer,
            onFinish: (done) => { finishTimer(done ? "done" : "notdone"); closeWs(); },
          } : null}
        />
      )}
      {wsOpen && res && res.act === "solve" && res.maps === undefined && res.phys === undefined && inMode(res.subject) && (() => {
        const rs = byCode(res.subject);
        const parts = splitSolve(res.text) || { exercise: res.text, formulas: "", practice: "", solution: "" };
        // Thorough writes one answer: the part being written is the last one started.
        const writing = !busy ? [] : res.writing.length ? res.writing : [[...PART_KEYS].reverse().find((k) => parts[k]) || "exercise"];
        return (
          <SolveWorkspace
            key={runNo}
            title={res.title}
            task={res.task}
            parts={parts}
            writing={writing}
            streaming={busy}
            status={res.status}
            err={res.err}
            tnote={res.tnote}
            label={(k) => partLabel(k, rs?.kind || "general", rs ? subjectMode(rs) : mode)}
            layout={layout}
            isDefault={sameLayout(layout, defLayout)}
            onLayout={setLayout}
            onSaveDefault={() => { setDefLayout(layout); saveDefaultLayout(layout); }}
            onResetLayout={() => setLayout(defLayout)}
            onPin={(md) => movePin(newPin(pinTitle(res), md, pin), true)}
            onCopy={copy}
            copyLbl={copyLbl}
            onStop={() => ctlRef.current?.abort()}
            onClose={closeWs}
            tutor={tutorFor(res.subject)}
            timer={active && active.subject === res.subject ? {
              time: clock(elapsed(active)),
              running: !active.pausedAt,
              onToggle: toggleTimer,
              onFinish: (done) => { finishTimer(done ? "done" : "notdone"); closeWs(); },
            } : null}
          />
        );
      })()}
      {toDeck && res && res.cards.length > 0 && <SaveToDeck cards={res.cards} deck={res.subject + "::" + (res.title.split(" · ").slice(2).join(" · ") || res.task || "Cards").replace(/::/g, " ").slice(0, 80)} onClose={() => setToDeck(false)} />}
      {pin && <PinnedExercise pin={pin} onChange={movePin} onClose={unpin} />}
      {poemAdd && (
        <AddPoem
          poem={null}
          subject={poemAdd}
          subjects={schoolSubjects}
          notionOk={!svc || svc.notion}
          claudeOk={!!svc?.claude}
          onSave={async (x) => {
            const p = await addPoem(x, { notionOk: !svc || svc.notion, subjects: schoolSubjects, onEvents: (f) => setEvents((cur) => f(cur || [])), onErr: () => {} });
            setPoemStart(p.id);
            goTab("poems");
          }}
          onClose={() => setPoemAdd(null)}
        />
      )}

      {tab === "revise" && (
        <Revise
          view={revView}
          onView={(v) => { setDeckStart(null); setRevView(v); }}
          withTests={!explore}
          upcoming={(tests || []).filter((t) => inMode(t.subject) && isUpcoming(t)).length}
          tests={
            <Tests
              subjects={schoolSubjects}
              tasks={tasks}
              notes={notes}
              tests={tests}
              err={testsErr}
              sessions={sessions}
              claudeOk={!!svc?.claude}
              notionOk={!svc || svc.notion}
              openId={openTest}
              activeTestId={active?.testId || null}
              onOpen={setOpenTest}
              onTests={(f) => setTests((cur) => f(cur || []))}
              onNotes={(f) => setNotes((cur) => f(cur || []))}
              onTasks={openTasks}
              onStudy={studyFor}
              onStudyDeck={studyDeck}
            />
          }
          cards={
            <Flashcards
              key={deckStart?.deck || ""}
              notionOk={!svc || svc.notion}
              claudeOk={!!svc?.claude}
              tests={explore ? [] : (tests || []).filter((t) => inMode(t.subject))}
              start={deckStart}
              onOpenTest={openTestTab}
            />
          }
          poems={<Poems key={poemStart || ""} start={poemStart} subjects={schoolSubjects} notionOk={!svc || svc.notion} claudeOk={!!svc?.claude} onEvents={(f) => setEvents((cur) => f(cur || []))} />}
        />
      )}
      {tab === "notes" && (
        <Notebook
          notes={notes && notes.filter((x) => inMode(x.subject))}
          err={notesErr}
          kinds={KIND_LABEL}
          subjects={modeSubjects}
          tests={explore ? [] : (tests || []).filter((t) => inMode(t.subject))}
          claudeOk={!!svc?.claude}
          notionOk={!svc || svc.notion}
          onDelete={deleteNote}
          onNotes={(f) => setNotes((cur) => f(cur || []))}
          onTests={(f) => setTests((cur) => f(cur || []))}
          onOpenTest={openTestTab}
          onStudyDeck={studyDeck}
          onAdd={() => openAdd("notes")}
          incoming={theoryIn}
          onIncomingDone={() => setTheoryIn(null)}
        />
      )}
      {tab === "stats" && <Homework sessions={sessions.filter((x) => inMode(x.subject))} subjects={modeSubjects} mode={mode} goalMin={goalMin} onGoal={setGoalMin} onDelete={(id) => setSessions((c) => c.filter((x) => x.id !== id))} />}
      {tab === "timetable" && !explore && ttOpen && <Timetable tt={tt} onSave={setTt} onBack={() => setTtOpen(false)} />}
      {tab === "timetable" && !explore && !ttOpen && (
        <Calendar
          tt={tt}
          subjects={schoolSubjects}
          tests={tests}
          events={events}
          err={eventsErr}
          notionOk={!svc || svc.notion}
          onTests={(f) => setTests((cur) => f(cur || []))}
          onEvents={(f) => setEvents((cur) => f(cur || []))}
          onOpenTest={openTestTab}
          onTimetable={() => setTtOpen(true)}
          start={calDay}
        />
      )}
      {tab === "settings" && (
        <Settings
          layout={defLayout}
          onLayout={(l) => { setDefLayout(l); saveDefaultLayout(l); setLayout(l); }}
          speed={speed}
          onSpeed={(v) => { setSpeed(v); saveSpeed(v); }}
          goalMin={goalMin}
          onGoal={setGoalMin}
          tt={tt}
          onTt={setTt}
          counts={tasks && notes ? { tasks: tasks.length, notes: notes.length, subjects: custom.length } : null}
          notionOk={!svc || svc.notion}
          onWipe={wipeNotion}
          sessions={sessions.length}
          onClearDevice={clearDevice}
        />
      )}
    </div>
  );
}
