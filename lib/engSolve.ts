// English Solve: four skills instead of one answer. Vocabulary (words from material, practised
// by typing them and saved to Flashcards), Reading (a VBE-style reading paper, see vbeReading.ts), Writing
// (arguments for an essay topic, then each paragraph checked) and Exercises (the general Solve).

import type { WordItem } from "./wordCards";

export type EngSkill = "vocab" | "reading" | "writing" | "exercises";
export const ENG_SKILLS: { key: EngSkill; name: string; desc: string }[] = [
  { key: "vocab", name: "Vocabulary", desc: "Hard words from your material, practised by typing them, then kept in Flashcards" },
  { key: "reading", name: "Reading", desc: "A full VBE-style reading test made the moment you press it: 4 parts, 20 points, checked for you" },
  { key: "writing", name: "Writing", desc: "Build arguments for your essay topic, then get every paragraph checked" },
  { key: "exercises", name: "Exercises", desc: "Any exercise from a photo or text: grammar, vocabulary, reading or writing, solved" },
];

// ---------- Writing ----------

export type EssayPart = "intro" | "body1" | "body2" | "concl";
export const ESSAY_PARTS: { key: EssayPart; name: string; hint: string }[] = [
  { key: "intro", name: "Introduction", hint: "Hook the reader, say what the essay is about in your own words, and what you will discuss." },
  { key: "body1", name: "Body paragraph 1", hint: "One side or one main point: a topic sentence, then reasons and an example." },
  { key: "body2", name: "Body paragraph 2", hint: "The other side or the next point, built the same way." },
  { key: "concl", name: "Conclusion", hint: "Sum up both sides and give your own opinion. No new arguments." },
];

export interface EssayCheck {
  read: string; // the paragraph as Claude read it off a photo; "" when typed
  score: number; // 0-10
  summary: string;
  criteria: { name: string; score: number; max: number; comment: string }[];
  good: string[];
  fixes: { quote: string; problem: string; better: string }[];
  vocab: { plain: string; better: string; why: string }[];
  tips: string[];
  improved: string;
}

export const ESSAY_CHECK_SCHEMA = {
  type: "object",
  properties: {
    read: { type: "string" },
    score: { type: "integer" },
    summary: { type: "string" },
    criteria: {
      type: "array",
      items: {
        type: "object",
        properties: { name: { type: "string" }, score: { type: "integer" }, max: { type: "integer" }, comment: { type: "string" } },
        required: ["name", "score", "max", "comment"],
        additionalProperties: false,
      },
    },
    good: { type: "array", items: { type: "string" } },
    fixes: {
      type: "array",
      items: {
        type: "object",
        properties: { quote: { type: "string" }, problem: { type: "string" }, better: { type: "string" } },
        required: ["quote", "problem", "better"],
        additionalProperties: false,
      },
    },
    vocab: {
      type: "array",
      items: {
        type: "object",
        properties: { plain: { type: "string" }, better: { type: "string" }, why: { type: "string" } },
        required: ["plain", "better", "why"],
        additionalProperties: false,
      },
    },
    tips: { type: "array", items: { type: "string" } },
    improved: { type: "string" },
  },
  required: ["read", "score", "summary", "criteria", "good", "fixes", "vocab", "tips", "improved"],
  additionalProperties: false,
} as const;

const str = (x: unknown) => (typeof x === "string" ? x.trim() : "");
const int = (x: unknown, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(Number(x) || 0)));
const list = (x: unknown) => (Array.isArray(x) ? x : []) as Record<string, unknown>[];

export function cleanCheck(d: unknown): EssayCheck | null {
  if (!d || typeof d !== "object") return null;
  const o = d as Record<string, unknown>;
  const c: EssayCheck = {
    read: str(o.read),
    score: int(o.score, 0, 10),
    summary: str(o.summary),
    criteria: list(o.criteria).map((x) => { const max = int(x.max, 1, 20); return { name: str(x.name), score: int(x.score, 0, max), max, comment: str(x.comment) }; }).filter((x) => x.name),
    good: (Array.isArray(o.good) ? o.good : []).map(str).filter(Boolean),
    fixes: list(o.fixes).map((x) => ({ quote: str(x.quote), problem: str(x.problem), better: str(x.better) })).filter((x) => x.problem || x.better),
    vocab: list(o.vocab).map((x) => ({ plain: str(x.plain), better: str(x.better), why: str(x.why) })).filter((x) => x.plain && x.better),
    tips: (Array.isArray(o.tips) ? o.tips : []).map(str).filter(Boolean),
    improved: str(o.improved),
  };
  return c.summary || c.fixes.length || c.good.length ? c : null;
}

const WRITER = `You are an English writing teacher for a Lithuanian high-school student preparing for the English VBE exam (B2–C1). Write in clear, simple English; add a Lithuanian translation in brackets only for a tricky word.`;

// The arguments and plan for an essay topic, streamed as Markdown.
export function essayPlanPrompt(task: string, n: string) {
  return `${WRITER}

The student got the writing task below. Help them BUILD the essay themselves: give them ideas and structure, not a finished essay.
Start directly with "## What the task wants" — no introduction.

## What the task wants
The essay type (for and against, opinion, problem and solution, compare and contrast…) in one line, who it is for and the style (formal or neutral), and the length if the task gives one. One line on the mistake students most often make with this type.

## Arguments
For a for and against essay: "### For" and "### Against", each with 3 arguments. For an opinion essay: "### Reasons for my view" (3) and "### The opposing view" (1–2, with how to answer it). For other types use the headings that fit.
Each argument: a **bold one-line point**, then "Why:" one sentence explaining it, then "Example:" a concrete example, fact or everyday situation the student could use. Order them from strongest to weakest.

## Paragraph plan
Exactly four bullets: **Introduction**, **Body paragraph 1**, **Body paragraph 2**, **Conclusion**. For each, what goes in it for THIS topic (which arguments go where) and one possible first sentence in italics.

## Linking phrases
8–10 phrases that fit this essay type (adding a point, contrasting, giving an example, concluding), as "phrase — when to use it".

## Topic vocabulary
10 C1-level words and phrases for this topic as "**word** — short meaning (LT: translation)".

Markdown only, no HTML. Keep it tight: short lines, no long paragraphs.

<task>
${task.slice(0, 4000)}
</task>${n ? `\n\nThe student's note: ${n.slice(0, 1000)}` : ""}`;
}

// One paragraph of the essay (or the whole essay) checked against the task.
export function essayCheckPrompt(task: string, part: EssayPart | "all", parts: Record<EssayPart, string>, hasPhoto: boolean) {
  const name = part === "all" ? "the whole essay" : ESSAY_PARTS.find((p) => p.key === part)!.name.toLowerCase();
  const draft = ESSAY_PARTS.map((p) => `[${p.name}]\n${parts[p.key].trim() || "(not written yet)"}`).join("\n\n");
  const what = part === "all"
    ? `Check the WHOLE essay. "criteria": four VBE-style criteria with "max" 10 each: "Task and content" (answers the task, both sides or a clear opinion, relevant ideas), "Organisation" (paragraphs, linking, logical order), "Vocabulary" (range, precision, collocations, register), "Grammar" (range and accuracy). "score" is the overall mark out of 10. "improved": "".`
    : `Check ONLY the ${name}. The other paragraphs are context: do not mark them. "criteria": []. "score": a mark out of 10 for how well this paragraph does its job. "improved": this paragraph rewritten at a strong C1 level, keeping the student's ideas and roughly their length, so they can see the difference.`;
  const job = ESSAY_PARTS.find((p) => p.key === part)?.hint;
  return `${WRITER}

The student is writing an essay for the task below. ${what}
${job ? `What a ${name} should do: ${job}\n` : ""}${hasPhoto ? `The student's ${name} is handwritten in the photo above: read it carefully into "read", word for word, keeping their mistakes, and check that. If the text box below also has text, the photo wins.\n` : `"read": "".\n`}
Fill:
- "summary": two or three sentences: how it reads overall and the ONE most important thing to improve.
- "good": 2–4 specific things done well, quoting the student's words where possible.
- "fixes": every real grammar, spelling, word-choice, register or logic mistake, most important first, up to 10: "quote" exactly as the student wrote it, "problem" in a few simple words, "better" the corrected version.
- "vocab": 4–8 vocabulary upgrades: a plain or repeated word or phrase the student used ("plain", quoted) and a more precise, C1-level replacement that fits the same sentence ("better"), with "why" (a short note on meaning, collocation or register).
- "tips": 2–4 short, practical tips for the next draft (structure, linking, arguments, examples, length).
Be honest but encouraging. Never invent mistakes; if something is fine, say so.

<task>
${task.slice(0, 4000) || "(the student did not write the task)"}
</task>

<essay_so_far>
${draft.slice(0, 20000)}
</essay_so_far>`;
}

// ---------- Kept on this device ----------

export interface EngDraft {
  task: string;
  plan: string;
  parts: Record<EssayPart, string>;
  checks: Partial<Record<EssayPart | "all", EssayCheck>>;
}
export const EMPTY_DRAFT: EngDraft = { task: "", plan: "", parts: { intro: "", body1: "", body2: "", concl: "" }, checks: {} };

export interface EngVocab { title: string; words: WordItem[] }

export const ENG_KEYS = {
  draft: "opti-eng-writing", // the essay being written
  vocab: "opti-eng-vocab", // the last word list
  reading: "opti-eng-reading-vbe", // the reading test being done
  skill: "opti-eng-skill", // the skill last open
} as const;

export const VOCAB_DECK = "English::Vocabulary";

export const words = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);
