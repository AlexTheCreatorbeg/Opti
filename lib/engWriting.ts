// English Writing, VBE style. Opti gives the student a task (topic + essay type + structure), the
// student writes it in one go or part by part, and gets a VBE mark with feedback at the end.
//
// The marks follow the NŠA tables for the B2+ English VBE essay (2024): Content 0–6, Text structure
// 0–4, Language resources 0–5, 15 in all, at least 250 words, with points taken off for a short essay.

// ---------- the essay types and the VBE marks ----------

export type EssayType = "opinion" | "forandagainst" | "causeeffect";
export const ESSAY_TYPES: Record<EssayType, { name: string; short: string }> = {
  opinion: { name: "Opinion essay", short: "Opinion" },
  forandagainst: { name: "For and against essay", short: "For and against" },
  causeeffect: { name: "Cause and effect essay", short: "Cause and effect" },
};
const TYPE_KEYS = Object.keys(ESSAY_TYPES) as EssayType[];

export type EssayPart = "intro" | "body1" | "body2" | "concl";
export const PART_KEYS: EssayPart[] = ["intro", "body1", "body2", "concl"];
export const PART_NAMES: Record<EssayPart, string> = { intro: "Introduction", body1: "Body paragraph 1", body2: "Body paragraph 2", concl: "Conclusion" };

export type CritKey = "content" | "structure" | "language";
export const VBE_CRITERIA: { key: CritKey; name: string; lt: string; max: number; what: string }[] = [
  { key: "content", name: "Content", lt: "Turinys", max: 6, what: "All of it is on the topic; the topic is developed in depth with suitable arguments backed by details or examples; different views are weighed, with logical conclusions; the writer's position is always clear and justified." },
  { key: "structure", name: "Text structure", lt: "Teksto struktūra", max: 4, what: "Logical and consistent; every paragraph is well developed, with its main idea clear and supporting details separated; ideas are linked with a variety of linking words, conjunctions, pronouns and lexical cohesion." },
  { key: "language", name: "Language", lt: "Kalbos ištekliai", max: 5, what: "Broad general and topic vocabulary, ideas said precisely; paraphrasing instead of repetition; one register kept all through; structures almost always correct, with only occasional slips in rare words, complex grammar, spelling or punctuation." },
];
export const VBE_MAX = 15;
export const VBE_MIN_WORDS = 250;

// Points the VBE takes off for a short essay (there is no upper limit).
export function lengthPenalty(n: number): { minus: number; zero: boolean; note: string } {
  if (n >= 230) return { minus: 0, zero: false, note: n >= VBE_MIN_WORDS ? `${n} words: long enough.` : `${n} words: a little under ${VBE_MIN_WORDS}, but no points are taken off yet (230 is the line).` };
  if (n <= 125) return { minus: 0, zero: true, note: `${n} words: 125 or fewer, so the VBE gives the whole essay 0.` };
  const minus = n >= 200 ? 1 : n >= 170 ? 2 : 3;
  return { minus, zero: false, note: `${n} words: under 230, so the VBE takes off ${minus} ${minus === 1 ? "point" : "points"}. Aim for ${VBE_MIN_WORDS}+.` };
}

export const words = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);

// ---------- the task Opti gives ----------

export interface EssayTask {
  type: EssayType;
  title: string;
  task: string; // the task as it would be printed on the exam paper
  about: string; // what this essay type is and what it must do
  position: string; // where and how the writer's own view goes
  parts: { key: EssayPart; what: string; include: string[]; starter: string; words: number }[];
  linking: { phrase: string; use: string }[];
  vocab: { word: string; meaning: string; lt: string }[];
}

export const ESSAY_TASK_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string" },
    task: { type: "string" },
    about: { type: "string" },
    position: { type: "string" },
    parts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          key: { type: "string", enum: PART_KEYS },
          what: { type: "string" },
          include: { type: "array", items: { type: "string" } },
          starter: { type: "string" },
          words: { type: "integer" },
        },
        required: ["key", "what", "include", "starter", "words"],
        additionalProperties: false,
      },
    },
    linking: {
      type: "array",
      items: {
        type: "object",
        properties: { phrase: { type: "string" }, use: { type: "string" } },
        required: ["phrase", "use"],
        additionalProperties: false,
      },
    },
    vocab: {
      type: "array",
      items: {
        type: "object",
        properties: { word: { type: "string" }, meaning: { type: "string" }, lt: { type: "string" } },
        required: ["word", "meaning", "lt"],
        additionalProperties: false,
      },
    },
  },
  required: ["title", "task", "about", "position", "parts", "linking", "vocab"],
  additionalProperties: false,
} as const;

const TOPIC_AREAS = [
  "technology and social media", "the environment and climate", "school and education", "health and lifestyle", "work and careers",
  "travel and tourism", "cities and the countryside", "sport", "family and friendship", "science and the future", "shopping and money",
  "the media and the news", "culture, art and music", "young people and their freedom", "food", "animals and nature", "languages and living abroad",
  "crime and safety", "volunteering and helping others", "fame and celebrities",
];
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

// The type and topic area for the next task: never the same type twice in a row.
export function nextTaskSeed(last: EssayType | null): { type: EssayType; area: string } {
  return { type: pick(TYPE_KEYS.filter((t) => t !== last)), area: pick(TOPIC_AREAS) };
}

const TEACHER = `You are an English writing teacher for a Lithuanian high-school student preparing for the English VBE exam (valstybinis brandos egzaminas, level B2+). Write in clear, simple English; add a Lithuanian translation in brackets only for a tricky word.`;

const TYPE_RULES: Record<EssayType, string> = {
  opinion: `An OPINION essay. The task asks the student whether they agree or disagree with a statement (or how far). The introduction states the writer's view clearly; each body paragraph gives one reason for that view with support; the conclusion restates the view in new words. One opposing view may be mentioned and answered.`,
  forandagainst: `A FOR AND AGAINST essay. The task asks the student to discuss the advantages and disadvantages (or arguments for and against) of something. The introduction presents the issue neutrally without giving an opinion; body paragraph 1 is the arguments for, body paragraph 2 the arguments against, each with support; the writer's own opinion appears only in the conclusion.`,
  causeeffect: `A CAUSE AND EFFECT essay. The task asks the student to explain why something happens and what it leads to (often also what could be done). The introduction presents the phenomenon and says the essay will look at its causes and effects; body paragraph 1 is the main causes, body paragraph 2 the main effects, each with examples; the conclusion sums up and gives the writer's view or a solution.`,
};

export function essayTaskPrompt(type: EssayType, area: string, avoid: string[]) {
  return `${TEACHER}

Write ONE writing task for the essay part of the English VBE, as it would be printed on the exam paper, plus the structure the student must follow. The student then writes the essay themselves, so give NO arguments or ideas of your own and no model essay.

Essay type: ${TYPE_RULES[type]}
Topic area: ${area}. Choose a specific, arguable topic in that area that a Lithuanian 17–18-year-old knows about and can find real arguments and examples for.${avoid.length ? `\nDo NOT use any of these recent topics: ${avoid.map((t) => `"${t}"`).join(", ")}.` : ""}

Fill:
- "title": the topic in 3–7 words, e.g. "Banning phones in schools".
- "task": the task exactly as on the paper: one or two sentences of situation (e.g. "Your class has been discussing…" or a short quoted statement), then the instruction naming the essay type, then "Write ${VBE_MIN_WORDS}–300 words." Plain text, 2–4 sentences, no bullet points.
- "about": two sentences: what this essay type is for, and what the examiner expects from it.
- "position": one sentence: where the student's own opinion goes in this essay type and how clearly (e.g. "Only in the conclusion…").
- "parts": exactly four, in order intro, body1, body2, concl. For each: "what" one sentence saying what this paragraph does in THIS essay type and topic (without giving the arguments); "include" 3–4 short checklist items (e.g. "a topic sentence that names the first cause", "an example from everyday life", "a linking word to open"); "starter" one useful sentence opener with a gap "…" that does not give away an argument (e.g. "One of the main reasons why … is that …"); "words" the target length so the four add up to about 270 (intro and conclusion about 50–60, body paragraphs about 80–90).
- "linking": 8 linking phrases that fit this essay type, as phrase and "use" (when to use it: adding, contrasting, giving an example, cause, result, concluding…).
- "vocab": 8 C1-level words or phrases for this topic, each with a short "meaning" and "lt" (the Lithuanian translation).`;
}

const str = (x: unknown) => (typeof x === "string" ? x.trim() : "");
const int = (x: unknown, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(Number(x) || 0)));
const list = (x: unknown) => (Array.isArray(x) ? x : []) as Record<string, unknown>[];
const strs = (x: unknown) => (Array.isArray(x) ? x : []).map(str).filter(Boolean);

export function cleanTask(d: unknown, type: EssayType): EssayTask | null {
  if (!d || typeof d !== "object") return null;
  const o = d as Record<string, unknown>;
  const got = list(o.parts);
  const parts = PART_KEYS.map((key, i) => {
    const x = got.find((p) => p.key === key) || got[i] || {};
    return { key, what: str(x.what), include: strs(x.include), starter: str(x.starter), words: int(x.words, 30, 150) || 60 };
  });
  const t: EssayTask = {
    type,
    title: str(o.title),
    task: str(o.task),
    about: str(o.about),
    position: str(o.position),
    parts,
    linking: list(o.linking).map((x) => ({ phrase: str(x.phrase), use: str(x.use) })).filter((x) => x.phrase),
    vocab: list(o.vocab).map((x) => ({ word: str(x.word), meaning: str(x.meaning), lt: str(x.lt) })).filter((x) => x.word),
  };
  return t.task && t.title ? t : null;
}

const taskText = (t: EssayTask) => `[${ESSAY_TYPES[t.type].name}] ${t.task}\n\nWhat this type must do: ${t.about} ${t.position}`;
const essayText = (parts: Record<EssayPart, string>) => PART_KEYS.map((k) => `[${PART_NAMES[k]}]\n${parts[k].trim() || "(not written yet)"}`).join("\n\n");

// ---------- one part checked (part by part) ----------

export interface PartCheck {
  read: string; // the paragraph as Claude read it off a photo; "" when typed
  score: number; // 0-10
  summary: string;
  good: string[];
  fixes: { quote: string; problem: string; better: string }[];
  vocab: { plain: string; better: string; why: string }[];
  tips: string[];
  improved: string;
}

const FIX = { type: "object", properties: { quote: { type: "string" }, problem: { type: "string" }, better: { type: "string" } }, required: ["quote", "problem", "better"], additionalProperties: false } as const;
const UPGRADE = { type: "object", properties: { plain: { type: "string" }, better: { type: "string" }, why: { type: "string" } }, required: ["plain", "better", "why"], additionalProperties: false } as const;

export const PART_CHECK_SCHEMA = {
  type: "object",
  properties: {
    read: { type: "string" },
    score: { type: "integer" },
    summary: { type: "string" },
    good: { type: "array", items: { type: "string" } },
    fixes: { type: "array", items: FIX },
    vocab: { type: "array", items: UPGRADE },
    tips: { type: "array", items: { type: "string" } },
    improved: { type: "string" },
  },
  required: ["read", "score", "summary", "good", "fixes", "vocab", "tips", "improved"],
  additionalProperties: false,
} as const;

const fixes = (x: unknown) => list(x).map((f) => ({ quote: str(f.quote), problem: str(f.problem), better: str(f.better) })).filter((f) => f.problem || f.better);
const upgrades = (x: unknown) => list(x).map((v) => ({ plain: str(v.plain), better: str(v.better), why: str(v.why) })).filter((v) => v.plain && v.better);

export function cleanPartCheck(d: unknown): PartCheck | null {
  if (!d || typeof d !== "object") return null;
  const o = d as Record<string, unknown>;
  const c: PartCheck = { read: str(o.read), score: int(o.score, 0, 10), summary: str(o.summary), good: strs(o.good), fixes: fixes(o.fixes), vocab: upgrades(o.vocab), tips: strs(o.tips), improved: str(o.improved) };
  return c.summary || c.fixes.length || c.good.length ? c : null;
}

export function partCheckPrompt(t: EssayTask, part: EssayPart, parts: Record<EssayPart, string>, hasPhoto: boolean) {
  const name = PART_NAMES[part].toLowerCase();
  const plan = t.parts.find((p) => p.key === part)!;
  return `${TEACHER}

The student is writing a VBE essay one paragraph at a time. Check ONLY the ${name}. The other paragraphs are context: do not mark them.
What the ${name} must do here: ${plan.what}${plan.include.length ? `\nIts checklist: ${plan.include.join("; ")}.` : ""}
Target length: about ${plan.words} words.
${hasPhoto ? `The student's ${name} is handwritten in the photo above: read it carefully into "read", word for word, keeping their mistakes, and check that. If the text below also has text for it, the photo wins.\n` : `"read": "".\n`}
Fill:
- "score": a mark out of 10 for how well this paragraph does its job in a VBE essay of this type (content and its role, organisation, language together).
- "summary": two or three sentences: how it reads and the ONE most important thing to improve before the next paragraph.
- "good": 2–4 specific things done well, quoting the student's words where possible.
- "fixes": every real grammar, spelling, word-choice, register or logic mistake, most important first, up to 10: "quote" exactly as the student wrote it, "problem" in a few simple words, "better" the corrected version.
- "vocab": 3–6 upgrades: a plain or repeated word the student used ("plain", quoted) and a more precise C1-level one that fits the same sentence ("better"), with "why".
- "tips": 2–3 short tips, at least one about the NEXT paragraph (what it should do and how to link to it), unless this is the conclusion.
- "improved": this paragraph rewritten at a strong C1 level, keeping the student's ideas and roughly their length.
Be honest but encouraging. Never invent mistakes; if something is fine, say so.

<task>
${taskText(t)}
</task>

<essay_so_far>
${essayText(parts).slice(0, 20000)}
</essay_so_far>`;
}

// ---------- the final report ----------

export type AreaKey = "task" | "structure" | "arguments" | "vocabulary" | "grammar" | "style";
export const AREAS: { key: AreaKey; name: string }[] = [
  { key: "task", name: "Task and essay type" },
  { key: "structure", name: "Structure" },
  { key: "arguments", name: "Arguments" },
  { key: "vocabulary", name: "Vocabulary" },
  { key: "grammar", name: "Grammar" },
  { key: "style", name: "Linking, register and spelling" },
];
export type Rating = "strong" | "ok" | "weak";

export interface EssayReport {
  read: string;
  offTopic: boolean;
  criteria: { key: CritKey; score: number; comment: string }[];
  summary: string;
  mistakes: { title: string; quote: string; better: string; why: string }[];
  areas: { key: AreaKey; rating: Rating; comment: string; examples: string[] }[];
  fixes: { quote: string; problem: string; better: string }[];
  vocab: { plain: string; better: string; why: string }[];
  good: string[];
  next: string[];
  model: string;
}

export const ESSAY_REPORT_SCHEMA = {
  type: "object",
  properties: {
    read: { type: "string" },
    offTopic: { type: "boolean" },
    criteria: {
      type: "array",
      items: {
        type: "object",
        properties: { key: { type: "string", enum: VBE_CRITERIA.map((c) => c.key) }, score: { type: "integer" }, comment: { type: "string" } },
        required: ["key", "score", "comment"],
        additionalProperties: false,
      },
    },
    summary: { type: "string" },
    mistakes: {
      type: "array",
      items: {
        type: "object",
        properties: { title: { type: "string" }, quote: { type: "string" }, better: { type: "string" }, why: { type: "string" } },
        required: ["title", "quote", "better", "why"],
        additionalProperties: false,
      },
    },
    areas: {
      type: "array",
      items: {
        type: "object",
        properties: {
          key: { type: "string", enum: AREAS.map((a) => a.key) },
          rating: { type: "string", enum: ["strong", "ok", "weak"] },
          comment: { type: "string" },
          examples: { type: "array", items: { type: "string" } },
        },
        required: ["key", "rating", "comment", "examples"],
        additionalProperties: false,
      },
    },
    fixes: { type: "array", items: FIX },
    vocab: { type: "array", items: UPGRADE },
    good: { type: "array", items: { type: "string" } },
    next: { type: "array", items: { type: "string" } },
    model: { type: "string" },
  },
  required: ["read", "offTopic", "criteria", "summary", "mistakes", "areas", "fixes", "vocab", "good", "next", "model"],
  additionalProperties: false,
} as const;

export function cleanReport(d: unknown): EssayReport | null {
  if (!d || typeof d !== "object") return null;
  const o = d as Record<string, unknown>;
  const crit = list(o.criteria);
  const area = list(o.areas);
  const r: EssayReport = {
    read: str(o.read),
    offTopic: o.offTopic === true,
    criteria: VBE_CRITERIA.map((c) => { const x = crit.find((k) => k.key === c.key) || {}; return { key: c.key, score: int(x.score, 0, c.max), comment: str(x.comment) }; }),
    summary: str(o.summary),
    mistakes: list(o.mistakes).map((x) => ({ title: str(x.title), quote: str(x.quote), better: str(x.better), why: str(x.why) })).filter((x) => x.title),
    areas: AREAS.map((a) => { const x = area.find((k) => k.key === a.key); return x ? { key: a.key, rating: (["strong", "ok", "weak"].includes(x.rating as string) ? x.rating : "ok") as Rating, comment: str(x.comment), examples: strs(x.examples) } : null; }).filter((x): x is EssayReport["areas"][number] => !!x && !!x.comment),
    fixes: fixes(o.fixes),
    vocab: upgrades(o.vocab),
    good: strs(o.good),
    next: strs(o.next),
    model: str(o.model),
  };
  return r.summary && r.criteria.some((c) => c.comment) ? r : null;
}

// The VBE mark: the three criteria, then the length rule and the off-topic rule.
export function vbeScore(r: EssayReport, n: number) {
  const raw = r.criteria.reduce((s, c) => s + c.score, 0);
  const len = lengthPenalty(n);
  const total = r.offTopic || len.zero ? 0 : Math.max(0, raw - len.minus);
  return { raw, total, len };
}

export function reportPrompt(t: EssayTask, essay: string, mode: "full" | "parts", photos: number) {
  return `${TEACHER}

The student wrote a whole essay for the VBE task below${mode === "parts" ? ", paragraph by paragraph (each paragraph already got short feedback; now mark the essay as a whole)" : " in one go"}. Mark it like a VBE examiner, then teach.
${photos ? `The essay is handwritten in the ${photos === 1 ? "photo" : `${photos} photos`} above, in order: read it carefully into "read", word for word, keeping the student's mistakes and paragraph breaks (a blank line between paragraphs), and mark that. If the text below also has text, the photos win.` : `"read": "".`}

Marks, using the official VBE B2+ essay tables (do NOT apply the length rule; Opti counts words itself):
${VBE_CRITERIA.map((c) => `- "${c.key}" (${c.lt}), 0–${c.max}. Top mark: ${c.what}`).join("\n")}
For each criterion give "score" and a "comment" of two sentences: why this mark and what would earn one more point. Be a fair, realistic examiner: a typical good B2 essay gets about 10–12 of 15, not full marks.
"offTopic": true only if the essay does not answer this topic at all (then the VBE gives 0).

Then:
- "summary": three sentences: the overall impression, the biggest strength, and the one change that would raise the mark most.
- "mistakes": the 3–5 MAIN mistakes, most costly first: the kind of mistake that repeats or that loses points (e.g. "Opinion given in the introduction of a for and against essay", "Present perfect vs past simple"). "title" a short name, "quote" one example from the essay, "better" its correction, "why" one or two simple sentences explaining the rule.
- "areas": one entry for EACH of: "task" (does it fit the task and the ${ESSAY_TYPES[t.type].name.toLowerCase()} rules), "structure" (paragraphs, topic sentences, order), "arguments" (how strong, developed and supported they are, examples), "vocabulary" (range, precision, repetition, collocations), "grammar" (range and accuracy), "style" (linking words, register, spelling, punctuation). Each: "rating" strong / ok / weak, "comment" two or three sentences, "examples" 1–3 short quotes or concrete suggestions.
- "fixes": every other real mistake, up to 15: "quote" exactly as written, "problem" in a few words, "better" the correction.
- "vocab": 5–8 upgrades: "plain" a plain or repeated word the student used, "better" a C1 replacement for the same sentence, "why".
- "good": 3–4 specific things done well, quoting the student.
- "next": 3 short, practical things to practise for the next essay.
- "model": the student's essay rewritten as a 15/15 VBE essay of about 270 words, keeping their ideas and structure, with a blank line between paragraphs.
Never invent mistakes.

<task>
${taskText(t)}
</task>

<essay>
${essay.slice(0, 20000) || "(the essay is in the photos)"}
</essay>`;
}

// ---------- kept on this device ----------

export type WriteMode = "full" | "parts";
export interface WritingState {
  task: EssayTask | null;
  mode: WriteMode | null;
  full: string;
  parts: Record<EssayPart, string>;
  checks: Partial<Record<EssayPart, PartCheck>>;
  step: number; // part by part: the part being written, 0-3
  report: EssayReport | null;
  reportWords: number; // the word count the report was marked with
}
export const EMPTY_WRITING: WritingState = { task: null, mode: null, full: "", parts: { intro: "", body1: "", body2: "", concl: "" }, checks: {}, step: 0, report: null, reportWords: 0 };

export const WRITING_KEYS = {
  state: "opti-eng-essay", // the essay being written
  recent: "opti-eng-essay-recent", // the last topics, so new tasks don't repeat them
} as const;
