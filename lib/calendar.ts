// The Calendar tab's sums: which lessons, tests and events fall on a date.
// Lessons repeat from the weekly timetable; tests and events have real dates.

import { DAY, JSDAY, dayKey } from "./time";
import { ttMatch, type Subject } from "./subjects";
import type { Day, Lesson } from "./timetable";
import type { EventRow, TestRow } from "./types";

// Local midnight of a YYYY-MM-DD date.
export const fromKey = (k: string) => {
  const [y, m, d] = k.split("-").map(Number);
  return new Date(y, m - 1, d);
};

// The six weeks shown for a month, Monday first, as YYYY-MM-DD.
export function monthGrid(year: number, month: number): string[] {
  const first = new Date(year, month, 1);
  const start = new Date(year, month, 1 - ((first.getDay() + 6) % 7));
  // Noon steps, so a daylight-saving change never skips or repeats a day.
  const noon = start.getTime() + DAY / 2;
  return Array.from({ length: 42 }, (_, i) => dayKey(noon + i * DAY));
}

// The seven days of the week a date is in, Monday first.
export function weekGrid(k: string): string[] {
  const d = fromKey(k);
  const noon = d.getTime() - ((d.getDay() + 6) % 7) * DAY + DAY / 2;
  return Array.from({ length: 7 }, (_, i) => dayKey(noon + i * DAY));
}

// "Oct 26 – Nov 1, 2026", in the reader's own date order.
export function weekName(days: string[]): string {
  const day = (k: string) => fromKey(k).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  return `${day(days[0])} – ${day(days[6])}, ${fromKey(days[6]).getFullYear()}`;
}

// The week to open on: this one, or the next on a weekend, when this one's lessons are over.
export function startWeek(k: string): string {
  const d = fromKey(k);
  if (d.getDay() === 6 || d.getDay() === 0) d.setDate(d.getDate() + (d.getDay() === 6 ? 2 : 1));
  return dayKey(d.getTime());
}

export const covers = (e: Pick<EventRow, "date" | "end">, k: string) => e.date <= k && k <= (e.end || e.date);
export const eventsOn = (events: EventRow[], k: string) => events.filter((e) => covers(e, k));
export const testsOn = (tests: TestRow[], k: string) => tests.filter((t) => t.date === k);

// That weekday's lessons, or none on a day off.
export function lessonsOn(tt: Day[] | null, events: EventRow[], k: string): Lesson[] {
  if (!tt?.length || events.some((e) => e.kind === "Day off" && covers(e, k))) return [];
  return tt.find((d) => d.day === JSDAY[fromKey(k).getDay()])?.lessons || [];
}

// A day's lessons laid on numbered periods, so every day of a week lines up:
// the same subject twice in a row is one block, a missing period is a free one,
// and periods before the first lesson are empty.
export type Slot =
  | { kind: "lesson"; n: number; span: number; lesson: Lesson }
  | { kind: "free" | "empty"; n: number; span: 1 };

export function slotsOf(lessons: Lesson[]): Slot[] {
  const by = new Map(lessons.map((l) => [l.n, l]));
  const first = Math.min(...lessons.map((l) => l.n));
  const end = Math.max(...lessons.map((l) => l.n));
  const out: Slot[] = [];
  for (let n = 1; n <= end; n++) {
    const l = by.get(n);
    const prev = out[out.length - 1];
    if (l && prev?.kind === "lesson" && prev.lesson.subject === l.subject && prev.n + prev.span === n) prev.span++;
    else if (l) out.push({ kind: "lesson", n, span: 1, lesson: l });
    else out.push({ kind: n > first && n < end ? "free" : "empty", n, span: 1 });
  }
  return out;
}

// The subject a lesson is, for its colour and code.
export const lessonSubject = (subjects: Subject[], l: Lesson) => subjects.find((s) => ttMatch(s).test(l.subject)) || null;

export const longDate = (k: string) => fromKey(k).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
export const monthName = (year: number, month: number) => new Date(year, month, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" });
