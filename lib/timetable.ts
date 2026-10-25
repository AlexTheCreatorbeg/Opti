import { JSDAY, WEEK } from "./time";

export interface Lesson {
  n: number;
  start: string | null;
  end: string | null;
  subject: string;
  room: string | null;
}
export interface Day {
  day: string;
  lessons: Lesson[];
}

export const toMin = (t: unknown) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || "").trim());
  return m ? +m[1] * 60 + +m[2] : null;
};
export const isMath = (x: string) => /mat|algebr|geometr/i.test(x || "");
export const span = (l: Lesson) => (l.start ? l.start + (l.end ? "–" + l.end : "") : "");

// Normalises whatever was saved or extracted into sorted, valid days.
export function cleanTT(data: unknown): Day[] {
  const raw = data && typeof data === "object" && Array.isArray((data as { days?: unknown }).days) ? (data as { days: unknown[] }).days : [];
  const days = raw
    .map((d) => {
      const o = (d || {}) as { day?: unknown; lessons?: unknown };
      const name = WEEK.find((w) => w.toLowerCase() === String(o.day || "").trim().toLowerCase());
      const lessons = (Array.isArray(o.lessons) ? o.lessons : [])
        .filter((l) => l && (l as { subject?: unknown }).subject)
        .map((l, i) => {
          const x = l as Record<string, unknown>;
          return {
            n: Number.isFinite(+(x.n as number)) && +(x.n as number) > 0 ? +(x.n as number) : i + 1,
            start: toMin(x.start) != null ? String(x.start).trim().padStart(5, "0") : null,
            end: toMin(x.end) != null ? String(x.end).trim().padStart(5, "0") : null,
            subject: String(x.subject).slice(0, 60),
            room: x.room ? String(x.room).slice(0, 20) : null,
          };
        });
      return name && lessons.length ? { day: name, lessons } : null;
    })
    .filter((d): d is Day => d !== null);
  days.sort((a, b) => WEEK.indexOf(a.day) - WEEK.indexOf(b.day));
  return days;
}

export interface Focus {
  d: Day;
  label: string;
  isToday: boolean;
  nm: number;
}

// Today while lessons remain, otherwise the next school day.
export function focusDay(days: Day[], now = new Date()): Focus | null {
  const nm = now.getHours() * 60 + now.getMinutes();
  const td = days.find((d) => d.day === JSDAY[now.getDay()]);
  if (td) {
    const last = td.lessons[td.lessons.length - 1];
    const lastEnd = toMin(last.end) != null ? toMin(last.end) : toMin(last.start);
    if (lastEnd == null || nm < lastEnd) return { d: td, label: "Today", isToday: true, nm };
  }
  for (let k = 1; k <= 7; k++) {
    const d = days.find((x) => x.day === JSDAY[(now.getDay() + k) % 7]);
    if (d) return { d, label: k === 1 ? "Tomorrow" : d.day, isToday: false, nm };
  }
  return null;
}

// Days until the next lesson matching re, 1 = tomorrow.
export function daysToLesson(tt: Day[] | null, re: RegExp): number | null {
  if (!tt || !tt.length) return null;
  const dow = new Date().getDay();
  for (let k = 1; k <= 7; k++) {
    const d = tt.find((x) => x.day === JSDAY[(dow + k) % 7]);
    if (d && d.lessons.some((l) => re.test(l.subject))) return k;
  }
  return null;
}
