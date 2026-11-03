// The test Opti makes after a test's review: active recall questions (answer from memory,
// then check) and practice exercises with their solutions. Claude writes it as JSON; it is
// kept in the Notebook as Markdown with fixed headings and read back from that.

import { KEYS, lsGet, lsSet } from "./storage";

export interface RecallQ {
  q: string;
  a: string;
}
export interface PracticeEx {
  task: string;
  points: number;
  solution: string;
}
export interface SelfTest {
  recall: RecallQ[];
  exercises: PracticeEx[];
}

export const SELF_TEST_SCHEMA = {
  type: "object",
  properties: {
    recall: {
      type: "array",
      items: {
        type: "object",
        properties: { q: { type: "string" }, a: { type: "string" } },
        required: ["q", "a"],
        additionalProperties: false,
      },
    },
    exercises: {
      type: "array",
      items: {
        type: "object",
        properties: { task: { type: "string" }, points: { type: "integer" }, solution: { type: "string" } },
        required: ["task", "points", "solution"],
        additionalProperties: false,
      },
    },
  },
  required: ["recall", "exercises"],
  additionalProperties: false,
} as const;

const HEADS = {
  lt: { recall: "Aktyvus prisiminimas", ex: "Pratimai", sol: "Sprendimai", pts: "tšk." },
  en: { recall: "Active recall", ex: "Exercises", sol: "Solutions", pts: "pts" },
};

// One line of text: a heading can't hold line breaks.
const oneLine = (s: string) => s.replace(/\s*\n+\s*/g, " ").trim();
// Headings inside an answer would split the note wrongly when read back: they become bold lines.
const body = (s: unknown) => String(s || "").replace(/^#{1,6}\s+(.*)$/gm, "**$1**").trim();

export function cleanSelfTest(d: unknown): SelfTest | null {
  const o = (d || {}) as { recall?: unknown; exercises?: unknown };
  const recall = (Array.isArray(o.recall) ? o.recall : [])
    .map((x: { q?: unknown; a?: unknown }) => ({ q: oneLine(String(x?.q || "").replace(/^#+\s*/, "")), a: body(x?.a) }))
    .filter((x) => x.q && x.a)
    .slice(0, 40);
  const exercises = (Array.isArray(o.exercises) ? o.exercises : [])
    .map((x: { task?: unknown; points?: unknown; solution?: unknown }) => ({
      task: body(x?.task),
      points: Math.max(1, Math.min(20, Math.round(Number(x?.points) || 1))),
      solution: body(x?.solution),
    }))
    .filter((x) => x.task)
    .slice(0, 20);
  return recall.length || exercises.length ? { recall, exercises } : null;
}

// As Markdown for the Notebook: readable in Notion, and read back by selfTestFromMd.
export function selfTestToMd(t: SelfTest, lang: "lt" | "en") {
  const H = HEADS[lang];
  return [
    `## ${H.recall}`,
    ...t.recall.map((x, i) => `### ${i + 1}. ${x.q}\n\n${x.a}`),
    `## ${H.ex}`,
    ...t.exercises.map((x, i) => `### ${i + 1}. (${x.points} ${H.pts})\n\n${x.task}`),
    `## ${H.sol}`,
    ...t.exercises.map((x, i) => `### ${i + 1}.\n\n${x.solution}`),
  ].join("\n\n");
}

// The "### n. …" items of one "## " section, in either language.
function items(md: string, names: string[]) {
  const lines = md.split("\n");
  const start = lines.findIndex((l) => names.some((n) => l.trim().toLowerCase() === "## " + n.toLowerCase()));
  if (start < 0) return null;
  let end = lines.findIndex((l, i) => i > start && /^##\s/.test(l));
  if (end < 0) end = lines.length;
  const body = lines.slice(start + 1, end).join("\n");
  return body.split(/^###\s+/m).slice(1).map((b) => {
    const [head, ...rest] = b.split("\n");
    return { head: head.replace(/^\d+\.\s*/, "").trim(), body: rest.join("\n").trim() };
  });
}

// Reads a test back from its note. null when the note isn't in this shape (an older practice test).
export function selfTestFromMd(md: string): SelfTest | null {
  const rec = items(md, [HEADS.lt.recall, HEADS.en.recall]);
  const ex = items(md, [HEADS.lt.ex, HEADS.en.ex]);
  if (!rec && !ex) return null;
  const sol = items(md, [HEADS.lt.sol, HEADS.en.sol]) || [];
  return {
    recall: (rec || []).filter((x) => x.head).map((x) => ({ q: x.head, a: x.body })),
    exercises: (ex || []).map((x, i) => ({
      task: x.body,
      points: Number(x.head.match(/(\d+)/)?.[1]) || 1,
      solution: sol[i]?.body || "",
    })),
  };
}

// How the student did on a test's active recall, last time, kept on this device.
export interface RecallScore {
  known: number;
  total: number;
  at: number;
}
const loadScores = () => lsGet<Record<string, RecallScore>>(KEYS.recall, {});
export const recallScore = (testId: string): RecallScore | null => loadScores()[testId] || null;
export function saveRecallScore(testId: string, s: RecallScore) {
  lsSet(KEYS.recall, { ...loadScores(), [testId]: s });
}
