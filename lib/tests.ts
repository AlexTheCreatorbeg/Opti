// The Tests tab's sums: when a test is, how ready the student is, and the topics
// a subject's homework falls into. Everything is worked out from data Opti already has.

import { DAY, startOfDay } from "./time";
import type { NoteRow, Session, TaskRow, TestRow } from "./types";

export interface Topic {
  name: string;
  ids: string[]; // Homework rows, oldest first
}

const localDay = (d: string) => {
  const [y, m, dd] = d.split("-").map(Number);
  return new Date(y, m - 1, dd).getTime();
};

// Whole days from today to the test: 0 today, negative once it's past, null with no date.
export const daysUntil = (t: Pick<TestRow, "date">, now = Date.now()) => (t.date ? Math.round((localDay(t.date) - startOfDay(now)) / DAY) : null);

export function whenText(days: number | null) {
  if (days == null) return "No date yet";
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days === -1) return "Yesterday";
  return days < 0 ? `${-days} days ago` : `In ${days} days`;
}

export const testDate = (t: Pick<TestRow, "date">) =>
  t.date ? new Date(localDay(t.date)).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }) : "";

export const isUpcoming = (t: TestRow, now = Date.now()) => t.status !== "Done" && (daysUntil(t, now) ?? 0) >= 0;

// Study time that counts fully towards being ready for a test.
export const STUDY_GOAL_MS = 60 * 60000;

// How ready the student is: a review read, the test made, how much of its active recall they
// knew last time, flashcards made and time spent on it (and, on older tests, homework finished).
// pct weighs them into one number.
export function readiness(t: TestRow, tasks: TaskRow[] | null, notes: NoteRow[] | null, sessions: Session[], recall: { known: number; total: number } | null = null) {
  const mine = t.taskIds.map((id) => (tasks || []).find((x) => x.id === id)).filter((x): x is TaskRow => !!x);
  const open = mine.filter((x) => x.status !== "Done");
  const outs = (notes || []).filter((n) => t.noteIds.includes(n.id));
  const has = (k: NoteRow["kind"]) => outs.some((n) => n.kind === k);
  const ms = sessions
    .filter((s) => s.testId === t.id || (s.act === "solve" && s.taskIds?.some((id) => t.taskIds.includes(id))))
    .reduce((a, s) => a + s.ms, 0);
  const review = has("review"), mock = has("mock"), cards = has("cards");
  const done = mine.length - open.length;
  const known = recall && recall.total ? recall.known / recall.total : 0;
  const time = Math.min(1, ms / STUDY_GOAL_MS);
  const pct = Math.round(
    mine.length
      ? 35 * (done / mine.length) + 15 * +review + 10 * +mock + 20 * known + 5 * +cards + 15 * time
      : 25 * +review + 10 * +mock + 35 * known + 10 * +cards + 20 * time,
  );
  return { total: mine.length, done, open, review, mock, cards, known, ms, pct };
}

// Tasks grouped by textbook page: the topics to offer before Claude has grouped them.
export function byPage(list: TaskRow[]): Topic[] {
  const out: Topic[] = [];
  for (const t of list) {
    const name = t.page != null ? `p. ${t.page}` : "Without a page";
    const g = out.find((x) => x.name === name);
    if (g) g.ids.push(t.id);
    else out.push({ name, ids: [t.id] });
  }
  return out;
}

// Saved topics kept to the tasks that still exist; tasks added since go in by page.
export function mergeTopics(saved: Topic[] | undefined, list: TaskRow[]): { topics: Topic[]; loose: number } {
  const have = new Set(list.map((t) => t.id));
  const topics = (saved || []).map((g) => ({ name: g.name, ids: g.ids.filter((id) => have.has(id)) })).filter((g) => g.ids.length);
  const placed = new Set(topics.flatMap((g) => g.ids));
  const rest = list.filter((t) => !placed.has(t.id));
  return { topics: topics.concat(byPage(rest).map((g) => ({ ...g, name: saved ? `New · ${g.name}` : g.name }))), loose: saved ? rest.length : 0 };
}

// Every test has its own flashcard deck, inside the subject's: MTH::Derivatives test.
// Flashcards made on the test go in it, and the Flashcards view links the deck back.
export const testDeck = (t: Pick<TestRow, "subject" | "name">) => `${t.subject}::${t.name.replace(/::/g, " ").trim() || "Test"}`;

// The test a deck belongs to: the deck itself or a deck inside it. Upcoming tests first.
export function deckTest(deck: string, tests: TestRow[] | null, now = Date.now()) {
  const mine = (tests || []).filter((t) => deck === testDeck(t) || deck.startsWith(testDeck(t) + "::"));
  return mine.find((t) => isUpcoming(t, now)) || mine[0] || null;
}
