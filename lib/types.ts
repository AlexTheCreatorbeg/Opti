import type { MapSlot, SolveMap } from "./solveMap";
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
  taskIds?: string[]; // the homework timed
}

export interface Active {
  subject: SubjectCode;
  act: Act;
  task: string;
  taskId?: string | null;
  taskIds?: string[]; // every task in a multi-task Solve; taskId is the first
  start: number;
  pausedMs: number;
  pausedAt: number | null;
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

export interface SavedResult {
  subject: SubjectCode;
  act: Act;
  task: string;
  title: string;
  text: string | null;
  map?: MapSlot[] | SolveMap | null; // a Solve Map per exercise (text holds them as Markdown too); one SolveMap in older saves
  at: number;
}

export const elapsed = (a: Active) => Math.max(0, (a.pausedAt || Date.now()) - a.start - (a.pausedMs || 0));
