import type { FoundExercise } from "./types";

// "7b)" → { base: "7", parts: ["b"] }; "3.15" → { base: "3.15", parts: [] }.
function split(s: string): { base: string; parts: string[] } | null {
  const m = s.toLowerCase().replace(/\s+/g, "").replace(/[.)]+$/, "").match(/^(\d+(?:[.,]\d+)*)\(?([a-zčęėįšųūž]*)\)?$/);
  return m ? { base: m[1].replace(",", "."), parts: [...m[2]] } : null;
}

// Reads what the student typed, like "3, 5, 7b" or "10-12, 14ac", and finds those exercises.
// A bare number picks the whole exercise (all its sub-parts); "7b" picks only part b of 7.
// Returns which exercises match (by index), the parts asked for, and what matched nothing.
export function matchNumbers(input: string, list: FoundExercise[]) {
  const picked = new Map<number, string[]>(); // index → parts; empty means the whole exercise
  const missing: string[] = [];
  const tokens: string[] = [];
  for (const raw of input.split(/[,;\s]+(?![a-z]\b)/i).map((t) => t.trim()).filter(Boolean)) {
    const range = raw.match(/^(\d+)\s*[-–]\s*(\d+)$/);
    if (range && Number(range[2]) >= Number(range[1]) && Number(range[2]) - Number(range[1]) <= 50) {
      for (let n = Number(range[1]); n <= Number(range[2]); n++) tokens.push(String(n));
    } else tokens.push(raw);
  }
  const exs = list.map((e) => split(e.exercise));
  for (const tok of tokens) {
    const t = split(tok);
    let hit = false;
    exs.forEach((ex, i) => {
      if (!t || !ex || ex.base !== t.base) return;
      // "7" picks every printed 7, 7a, 7b; "7b" picks a printed "7b", or part b of a printed "7".
      if (t.parts.length && ex.parts.length && !ex.parts.every((p) => t.parts.includes(p))) return;
      hit = true;
      const want = t.parts.length && !ex.parts.length ? t.parts : [];
      const had = picked.get(i);
      // A whole exercise stays whole; parts asked for twice add up.
      picked.set(i, had === undefined ? want : had.length && want.length ? [...new Set([...had, ...want])].sort() : []);
    });
    if (!hit) missing.push(tok);
  }
  return { picked, missing };
}

// "b)" or "a), c)", for labels and the line added to the saved exercise.
export const partsLabel = (parts: string[]) => parts.map((p) => p + ")").join(", ");
