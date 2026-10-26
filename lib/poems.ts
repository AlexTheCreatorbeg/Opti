// Poems learned by heart (eilėraščiai): the text split into stanzas, Claude's memory hints,
// and how far the student has got. Learning goes stanza by stanza, hiding more of the
// words each step; a learned poem comes back for review on a widening schedule that
// always lands the day before it has to be recited.

import { DAY, dayKey } from "./time";
import type { SubjectCode } from "./subjects";

// Claude's help for one stanza: what it says, and a picture to imagine that holds it.
export interface StanzaHelp {
  gist: string;
  picture: string;
}

export interface PoemProgress {
  learned: number[]; // stanzas passed from memory
  reviews: number; // whole-poem reviews passed in a row
  due: string | null; // the next whole-poem review (YYYY-MM-DD), once every stanza is learned
  weak: number[]; // stanzas missed in the last review
  last: string | null; // the last day practised
}

export interface Poem {
  id: string; // "l…" while it lives only in this browser
  url: string;
  subject: SubjectCode;
  title: string;
  author: string;
  stanzas: string[][]; // lines of each stanza
  about: string; // what the poem is about, in two or three sentences
  help: StanzaHelp[]; // one per stanza; empty until Claude has written them
  by: string | null; // the day it has to be recited (YYYY-MM-DD)
  prog: PoemProgress;
  created: number;
}

export type PoemFields = Partial<Pick<Poem, "subject" | "title" | "author" | "stanzas" | "about" | "help" | "by" | "prog">>;

export const NEW_PROGRESS: PoemProgress = { learned: [], reviews: 0, due: null, weak: [], last: null };

// Pasted text to stanzas: a blank line starts a new one. A poem pasted without blank lines
// is cut every four lines, the usual stanza.
export function splitPoem(text: string): string[][] {
  const lines = text.replace(/\r/g, "").split("\n").map((l) => l.replace(/\s+$/, ""));
  const out: string[][] = [];
  let cur: string[] = [];
  for (const l of lines) {
    if (l.trim()) cur.push(l.trim());
    else if (cur.length) { out.push(cur); cur = []; }
  }
  if (cur.length) out.push(cur);
  if (out.length === 1 && out[0].length > 6) {
    const all = out[0];
    return Array.from({ length: Math.ceil(all.length / 4) }, (_, i) => all.slice(i * 4, i * 4 + 4));
  }
  return out;
}

export const joinPoem = (stanzas: string[][]) => stanzas.map((s) => s.join("\n")).join("\n\n");

// ---------- hiding words ----------

// A word of a line, split from the punctuation around it so only the word is hidden.
export interface Tok {
  pre: string;
  word: string;
  post: string;
}

export function tokens(line: string): Tok[] {
  return line.split(/\s+/).filter(Boolean).map((t) => {
    const m = t.match(/^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/u)!;
    return { pre: m[1], word: m[2], post: m[3] };
  });
}

// How much of a stanza shows at each step of learning it.
export const STEPS = [
  { key: "read", name: "Read", tip: "Read it out loud three times. Picture the hint as you go." },
  { key: "some", name: "Some words hidden", tip: "Say the whole stanza out loud. Tap a gap only if you're stuck." },
  { key: "letters", name: "First letters", tip: "Only the first letter of each word is left. Say it out loud." },
  { key: "starts", name: "Line starts", tip: "Just the first word of each line. Say the rest from memory." },
  { key: "none", name: "From memory", tip: "Nothing on screen. Say it or type it, then check." },
] as const;
export type Hide = "all" | "some" | "letters" | "starts" | "none";
export const STEP_HIDE: Hide[] = ["all", "some", "letters", "starts", "none"];

// A steady pick of about two words in five, so the same gaps come back each time.
// Short words ("ir", "o") stay; a line always keeps a word.
function hiddenSome(line: number, i: number, word: string) {
  if (word.length < 3) return false;
  return ((line * 7 + i * 3) % 5) < 2;
}

// Whether the word at line li, place i is hidden at this step.
export function isHidden(hide: Hide, li: number, i: number, word: string) {
  if (!word) return false;
  if (hide === "all") return false;
  if (hide === "some") return hiddenSome(li, i, word);
  if (hide === "starts") return i > 0;
  return true; // letters (the first letter still shows) and none
}

// ---------- checking a typed stanza ----------

// Lowercase, no punctuation; "bare" also drops the Lithuanian marks (ą č ę ė į š ų ū ž).
const norm = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const bare = (w: string) => norm(w).normalize("NFD").replace(/\p{M}/gu, "");

export type Mark = "ok" | "close" | "miss";

export interface Check {
  marks: Mark[][]; // per line, per word of the real text
  extra: number; // words typed that aren't in the poem
  score: number; // 0..100, a word with only a missing accent mark counts
}

// Lines up what was typed with the real words (longest common run), word by word.
export function checkTyped(lines: string[], typed: string): Check {
  const real = lines.map((l) => tokens(l).map((t) => t.word).filter(Boolean));
  const flat = real.flat();
  const got = typed.split(/\s+/).map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")).filter(Boolean);
  const a = flat.map(bare);
  const b = got.map(bare);
  const n = a.length;
  const m = b.length;
  const L: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const flatMarks: Mark[] = new Array(n).fill("miss");
  let i = 0;
  let j = 0;
  let matched = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      flatMarks[i] = norm(flat[i]) === norm(got[j]) ? "ok" : "close";
      matched++;
      i++;
      j++;
    } else if (L[i + 1][j] >= L[i][j + 1]) i++;
    else j++;
  }
  const marks: Mark[][] = [];
  let k = 0;
  for (const r of real) { marks.push(flatMarks.slice(k, k + r.length)); k += r.length; }
  return { marks, extra: m - matched, score: n ? Math.round((100 * matched) / (n + (m - matched) / 2)) : 0 };
}

// A stanza counts as learned from 90 %: a word or two may slip.
export const PASS = 90;

// ---------- the plan and the review schedule ----------

export const addDays = (k: string, n: number) => {
  const [y, mo, d] = k.split("-").map(Number);
  return dayKey(new Date(y, mo - 1, d + n).getTime());
};
export const daysBetween = (from: string, to: string) => {
  const [y1, m1, d1] = from.split("-").map(Number);
  const [y2, m2, d2] = to.split("-").map(Number);
  return Math.round((new Date(y2, m2 - 1, d2).getTime() - new Date(y1, m1 - 1, d1).getTime()) / DAY);
};

const GAPS = [1, 2, 4, 7, 14, 30];

// The day of the next review after one passed (or failed), never after the day before reciting.
export function nextReview(p: PoemProgress, passed: boolean, today: string, by: string | null): PoemProgress {
  const reviews = passed ? p.reviews + 1 : 0;
  let due = addDays(today, passed ? GAPS[Math.min(reviews - 1, GAPS.length - 1)] : 1);
  if (by && by > today) {
    const eve = addDays(by, -1);
    if (due > eve) due = eve > today ? eve : by;
  }
  return { ...p, reviews, due, last: today };
}

export const isLearned = (p: Poem) => p.stanzas.length > 0 && p.prog.learned.length >= p.stanzas.length;

// The first stanza not learned yet.
export const nextStanza = (p: Poem) => p.stanzas.findIndex((_, i) => !p.prog.learned.includes(i));

// What to do with this poem today, in a few words, for its card.
export function todayLine(p: Poem, today: string): { text: string; urgent: boolean } {
  const left = p.stanzas.length - p.prog.learned.length;
  const days = p.by ? daysBetween(today, p.by) : null;
  if (left > 0) {
    if (days === null) return { text: `${left} ${left === 1 ? "stanza" : "stanzas"} to learn. One a day is plenty.`, urgent: false };
    if (days <= 0) return { text: days === 0 ? `Reciting today, ${left} ${left === 1 ? "stanza" : "stanzas"} still to learn.` : "The reciting day has passed.", urgent: days === 0 };
    const per = Math.ceil(left / Math.max(1, days - 1)) // the last day is for saying it whole;
    return { text: `Learn ${per} ${per === 1 ? "stanza" : "stanzas"} today to be ready ${days === 1 ? "tomorrow" : `in ${days} days`}.`, urgent: per > 1 };
  }
  if (p.prog.weak.length) return { text: `Practise stanza ${p.prog.weak.map((i) => i + 1).join(", ")} again.`, urgent: true };
  if (p.prog.due && p.prog.due <= today) return { text: "Review due today: say the whole poem once.", urgent: true };
  if (p.prog.due) return { text: `Learned. Next review ${p.prog.due === addDays(today, 1) ? "tomorrow" : "on " + p.prog.due}.`, urgent: false };
  return { text: "Learned.", urgent: false };
}
