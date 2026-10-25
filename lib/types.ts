import type { MapSlot, SolveMap } from "./solveMap";
import type { PhysSlot } from "./physSolve";
import type { Act, SubjectCode } from "./subjects";

export interface Session {
  id: string;
  subject: SubjectCode;
  act: Act;
  task: string;
  start: number;
  end: number;
  ms: number;
  status: "done" | "notdone";
  day: string;
  taskIds?: string[]; // the homework timed, so a test can count the time spent on its tasks
  testId?: string; // studying for a test (Tests tab)
}

export interface Active {
  subject: SubjectCode;
  act: Act;
  task: string;
  taskId?: string | null;
  taskIds?: string[]; // every task in a multi-task Solve; taskId is the first
  testId?: string; // studying for a test
  start: number;
  pausedMs: number;
  pausedAt: number | null;
}

// A note kept only in this browser, from before the Notebook moved to Notion.
export interface Note {
  id: string;
  subject: SubjectCode;
  kind: "formulas" | "conspect";
  task: string;
  title: string;
  md: string;
  created: number;
}

export type TaskStatus = "To do" | "Done" | "Not finished";

// One row of the Homework database in Notion.
export interface TaskRow {
  id: string;
  url: string;
  subject: SubjectCode;
  title: string;
  page: number | null;
  exercise: string;
  status: TaskStatus;
  assigned: boolean; // set as homework; false: extra practice, which never counts toward done
  added: number;
}

// solution: a finished Solve, kept whole. review and mock: made on the Tests tab.
// theory: written from material added on the Notebook tab.
export type NoteKind = "formulas" | "conspect" | "cards" | "solution" | "review" | "mock" | "theory";

// Notes that are theory: they can be pinned to a test and turned into flashcards.
export const THEORY_KINDS: NoteKind[] = ["theory", "formulas", "conspect"];

// One row of the Notebook database in Notion.
export interface NoteRow {
  id: string;
  url: string;
  subject: SubjectCode;
  kind: NoteKind;
  title: string;
  taskId: string | null;
  created: number;
}

export type TestStatus = "Upcoming" | "Done";

// One row of the Tests database in Notion: a test (atsiskaitymas), the homework it
// covers and everything made to prepare for it.
export interface TestRow {
  id: string;
  url: string;
  subject: SubjectCode;
  name: string;
  date: string | null; // YYYY-MM-DD
  status: TestStatus;
  grade: string;
  topics: string[];
  taskIds: string[]; // Homework rows it covers
  noteIds: string[]; // Notebook rows made for it: review, mock test, flashcards
  created: number;
}

// An exercise Claude found on a homework photo, offered to the student before saving.
export interface FoundExercise {
  page: number | null;
  exercise: string;
  name: string;
  text: string;
  image: number;
  figure: boolean;
  saved?: boolean; // already in the Homework database
  assigned?: boolean; // the student was set it as homework (default false: extra practice)
  parts?: string[]; // only these sub-parts were set, e.g. ["b"]; none means the whole exercise
}

// A photo picked in the browser, already shrunk and base64-encoded.
export interface Photo {
  data: string;
  mediaType: "image/jpeg";
  preview: string;
}

export interface Card {
  q: string;
  a: string;
}

// One word or phrase from Extract vocab.
export interface VocabWord {
  word: string;
  pos: string;
  meaning: string;
  lt: string;
  example: string;
}

export interface SavedResult {
  subject: SubjectCode;
  act: Act;
  task: string;
  title: string;
  text: string | null;
  cards: Card[] | null;
  words?: VocabWord[] | null;
  map?: MapSlot[] | SolveMap | null; // maths Solve: a Solve Map per exercise (text holds them as Markdown too); one SolveMap in older saves
  phys?: PhysSlot[] | null; // physics Solve: a solution per exercise (text holds them as Markdown too)
  at: number;
}

// A suggestion to save something to the Notebook in Notion.
export interface Offer {
  note: { subject: SubjectCode; kind: NoteKind; title: string; taskId: string | null; md?: string; cards?: Card[] };
  text: string;
  state: "ask" | "saving" | "saved" | "failed";
}

export const elapsed = (a: Active) => Math.max(0, (a.pausedAt || Date.now()) - a.start - (a.pausedMs || 0));

// What a calendar event is. "Day off" hides that day's lessons (holidays, strikes).
export const EVENT_KINDS = ["Event", "Trip", "Deadline", "Day off"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

// One row of the Events database in Notion: a school event on the Calendar tab.
// Tests are not events: they live in the Tests database and show on the calendar too.
export interface EventRow {
  id: string;
  url: string;
  name: string;
  kind: EventKind;
  date: string; // YYYY-MM-DD
  end: string | null; // last day, for something that lasts several days
  subject: SubjectCode | ""; // optional
  note: string;
  created: number;
}
