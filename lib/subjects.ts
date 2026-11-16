// Subjects: five built in, plus the student's own, kept in the Subjects database
// in Notion (see lib/subjectStore.ts) so they show up on every device.

// How Claude helps with a subject. The first five are the built-in subjects' own;
// a new subject picks one of CUSTOM_KINDS.
export type SubjectKind = "calc" | "phys" | "eco" | "lt" | "eng" | "general" | "lang";
export type SubjectCode = string;

// Opti's two modes: School (homework from school subjects) and Explore (topics the
// student picks to learn on their own). Every subject belongs to one of them.
export type Mode = "school" | "explore";
export const MODES: { key: Mode; name: string; desc: string; things: string; thing: string }[] = [
  { key: "school", name: "School", desc: "Homework and lessons", things: "Subjects", thing: "subject" },
  { key: "explore", name: "Explore", desc: "Learn what you want", things: "Topics", thing: "topic" },
];
export const modeInfo = (m: Mode) => MODES.find((x) => x.key === m)!;

// vocab and reading are English-only tools that work from pasted or dropped material.
// review is studying for a test on the Tests tab.
export type Act = "solve" | "conspect" | "cards" | "vocab" | "reading" | "review";
export const ACT_NAME: Record<Act, string> = { solve: "Solve", conspect: "Conspect", cards: "Flashcards", vocab: "Extract vocab", reading: "Custom reading", review: "Test prep" };
export const TITLES: Record<Act, string> = { solve: "Solution", conspect: "Conspect", cards: "Flashcards", vocab: "Vocabulary", reading: "Reading", review: "Review" };

// The features a subject can switch on.
export type Feature = "solve" | "conspect" | "cards";
export const FEATURES: { key: Feature; name: string; desc: string }[] = [
  { key: "solve", name: "Solve", desc: "Key rules, practice, then the full solution of the task" },
  { key: "conspect", name: "Conspect", desc: "Main points, formulas and theory of this topic" },
  { key: "cards", name: "Flashcards", desc: "Question and answer cards to review" },
];

export interface Subject {
  code: SubjectCode;
  name: string;
  kind: SubjectKind;
  color: string;
  features: Feature[];
  lang: "lt" | "en"; // the language Claude answers in
  tt: string; // how the subject is written in the timetable, for "Next lesson"
  notes: string; // the student's extra instructions for Claude
  id?: string; // the Notion row of a subject the student made
  mode?: Mode; // missing: School
}

export const subjectMode = (s: Subject): Mode => s.mode || "school";
// What the features are called in each mode: in Explore, Solve becomes Learn.
export const featureInfo = (f: Feature, mode: Mode) =>
  mode === "explore" && f === "solve"
    ? { name: "Learn", desc: "Key ideas, practice, then a full explanation of what you asked" }
    : mode === "explore" && f === "conspect"
      ? { name: "Conspect", desc: "The main points of the topic, short enough to revise from" }
      : FEATURES.find((x) => x.key === f)!;

const ALL: Feature[] = ["solve", "conspect", "cards"];

export const SUBJECTS: Subject[] = [
  { code: "MTH", name: "Mathematics", kind: "calc", color: "#3987e5", features: ALL, lang: "lt", tt: "matemat", notes: "" },
  { code: "PHS", name: "Physics", kind: "phys", color: "#d95926", features: ALL, lang: "lt", tt: "fizik", notes: "" },
  { code: "ECO", name: "Economics", kind: "eco", color: "#199e70", features: ALL, lang: "lt", tt: "ekonom", notes: "" },
  { code: "LT", name: "Lietuvių kalba", kind: "lt", color: "#c98500", features: ALL, lang: "lt", tt: "lietuv", notes: "" },
  { code: "ENG", name: "English", kind: "eng", color: "#d55181", features: ALL, lang: "en", tt: "angl", notes: "" },
];

export const CUSTOM_KINDS: { key: SubjectKind; name: string; desc: string; eg: string }[] = [
  { key: "calc", name: "Maths-style", desc: "Formulas and step-by-step solutions, all maths written properly", eg: "Algebra, statistics, IT problems" },
  { key: "phys", name: "Science with units", desc: "Given and find, SI units, formulas and calculations", eg: "Chemistry, astronomy" },
  { key: "general", name: "Theory and facts", desc: "Key terms, facts and dates, explained answers and essay plans", eg: "History, biology, geography" },
  { key: "lang", name: "Foreign language", desc: "Grammar rules, practice sentences and full answers with translations", eg: "German, Russian, French" },
];

// Colours for new subjects, picked to sit well next to the built-in five on the white UI.
export const PALETTE = ["#8b6cf0", "#2bb3c0", "#e0a020", "#e2557a", "#5bb85d", "#d0663b", "#4f7ee8", "#b06fd8", "#9aa3ad"];

export const BUILTIN_CODES = new Set(SUBJECTS.map((s) => s.code));
export const CODE_RE = /^[A-Z0-9]{2,5}$/;

export const findSubject = (list: Subject[], code: string) => list.find((s) => s.code === code);
export const subjectColor = (list: Subject[], code: string) => findSubject(list, code)?.color || "#888";

// The built-in subject with this code (the server checks custom ones in subjectStore).
export const subjectByCode = (code: string) => findSubject(SUBJECTS, code);

// Matches a timetable lesson name to a subject: its timetable text, else its name.
export function ttMatch(s: Subject): RegExp {
  const word = (s.tt || s.name).trim().toLowerCase().slice(0, 40);
  return new RegExp(word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
}

// A short code suggested from a name: "Biologija" -> "BIO", "Computer science" -> "CS".
export function suggestCode(name: string, taken: Set<string>): string {
  const words = name.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  if (!words.length) return "";
  const base = words.length > 1 ? words.map((w) => w[0]).join("").slice(0, 4) : words[0].slice(0, 3);
  let code = base.length >= 2 ? base : (words[0] + "X").slice(0, 2);
  for (let i = 2; taken.has(code) && i < 10; i++) code = base.slice(0, 4) + i;
  return code;
}
