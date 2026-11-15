// English Reading: a full Lithuanian English VBE (state exam) style reading paper, made the moment
// the student opens it. Four parts, 5 items each, 1 point per item, 20 points in all:
//   Part 1 (1–5)   match headings to paragraphs (A–H, A is the example, 2 extra)
//   Part 2 (6–10)  multiple choice, questions follow the order of the text
//   Part 3 (11–15) gapped text: sentences removed (A–H, A is the example, 2 extra)
//   Part 4 (16–20) complete the summary, one word or phrase for each gap
// Each part is a separate request so all four are written at the same time (one big answer is
// too much at once). Claude writes the content; the letters, the order of options and the answer
// key are made here, so the key can never disagree with what is on screen.

export type VbeKind = "headings" | "mcq" | "gaps" | "summary";
export const VBE_KINDS: VbeKind[] = ["headings", "mcq", "gaps", "summary"];
export const LETTERS = "ABCDEFGH".split("");

// A piece of text with numbered gaps in it: plain strings and gap numbers (0 is the example).
export type Bit = string | { gap: number };

interface Base { title: string; about: string; key: number[]; why: string[] } // key and why: index 0 is the example, 1–5 the items
export interface HeadingsPart extends Base { kind: "headings"; paras: string[]; list: string[] }
export interface McqPart extends Base { kind: "mcq"; paras: string[]; qs: { q: string; opts: string[] }[] }
export interface GapsPart extends Base { kind: "gaps"; paras: Bit[][]; list: string[] }
export interface SummaryPart extends Base { kind: "summary"; paras: string[]; summary: Bit[]; opts: string[][] }
export type VbePart = HeadingsPart | McqPart | GapsPart | SummaryPart;

export interface VbeTest {
  v: 2;
  at: number;
  parts: (VbePart | null)[]; // null while that part is still being written
  picks: (number | null)[][]; // picks[part][item 0–4]
  checked: boolean;
}
export const emptyTest = (): VbeTest => ({ v: 2, at: Date.now(), parts: [null, null, null, null], picks: VBE_KINDS.map(() => [null, null, null, null, null]), checked: false });

// The exam's numbering: Part 1 is 1–5, Part 2 is 6–10 and so on.
export const itemNo = (part: number, i: number) => part * 5 + i + 1;

// The instructions, worded like the exam paper.
export function instructions(part: number, p: VbePart) {
  const lead = `Part ${part + 1} (5 points, 1 point per item).`;
  const q = `${itemNo(part, 0)}–${itemNo(part, 4)}`;
  if (p.kind === "headings") return `${lead} Read the text about ${p.about}. For questions ${q}, match each paragraph with the most suitable heading from the list B–H. There are **two headings** that you do not need to use. There is an example (0).`;
  if (p.kind === "mcq") return `${lead} Read the text about ${p.about}. For questions ${q}, choose the correct answer. There is an example (0).`;
  if (p.kind === "gaps") return `${lead} Read the text about ${p.about}. Five sentences have been removed from the text. For questions ${q}, choose the most appropriate sentence from the list B–H. There are **two sentences** that you do not need to use. There is an example (0).`;
  return `${lead} Read the article about ${p.about}. For questions ${q}, complete the summary by choosing the correct answer. There is an example (0).`;
}

// ---------- what Claude fills ----------

const S = { type: "string" } as const;
const strs = { type: "array", items: S } as const;
const obj = (properties: Record<string, unknown>) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });

export const VBE_SCHEMAS = {
  headings: obj({ title: S, about: S, paragraphs: { type: "array", items: obj({ text: S, heading: S, why: S }) }, extra: strs }),
  mcq: obj({ title: S, about: S, paragraphs: strs, questions: { type: "array", items: obj({ q: S, options: strs, answer: { type: "integer" }, why: S }) } }),
  gaps: obj({ title: S, about: S, paragraphs: strs, sentences: { type: "array", items: obj({ text: S, why: S }) }, extra: strs }),
  summary: obj({ title: S, about: S, paragraphs: strs, summary: S, gaps: { type: "array", items: obj({ options: strs, answer: { type: "integer" }, why: S }) } }),
} as const;

const HEAD = `You write ONE part of a Lithuanian English VBE (valstybinis brandos egzaminas, the national school-leaving exam) reading paper, level B2–C1, for a student practising at home.
The text is an ORIGINAL article in the style of a quality British magazine or newspaper (The Guardian, BBC Future, National Geographic, The Economist): a clear title, a real-world topic with concrete facts, names, places, numbers and quotes from experts or ordinary people, a natural journalistic voice and C1 vocabulary. British spelling. Write it yourself; it must read like a real article, not like a textbook.
"title": the article's title. "about": what the text is about in 2–5 words, to finish the sentence "Read the text about …" (e.g. "AI in music", "throwaway plastic", "postcards").
Every "why": one short sentence in simple English saying why this answer is right, quoting the words in the text that prove it.
Plain text only: no Markdown, no HTML, no numbering inside the strings.`;

export function vbePrompt(kind: VbeKind, topic: string) {
  const t = `\nTopic area for this text: ${topic}. Pick one specific, interesting angle on it.`;
  if (kind === "headings")
    return `${HEAD}${t}

THIS PART: match headings to paragraphs.
"paragraphs": exactly 6, in the order of the article, 55–85 words each (about 420 words in all). The FIRST paragraph is the worked example (0). Each paragraph has ONE clear main idea that is different from the others.
Each paragraph's "heading": 3–8 words that sum up its main idea in DIFFERENT words from the paragraph (paraphrase, never copy its key words). Write headings like the exam does, e.g. "A surprising source of inspiration", "Not everyone is convinced".
"extra": exactly 2 more headings that fit NO paragraph, but sound possible: each one picks up a word, name or detail that appears in some paragraph, so only a student who reads for the main idea rejects it.
Each heading must fit exactly one paragraph. Make 1–2 pairs of paragraphs close in topic so the student has to read carefully.`;
  if (kind === "mcq")
    return `${HEAD}${t}

THIS PART: multiple choice.
"paragraphs": the article, 450–550 words in 6–7 paragraphs.
"questions": exactly 6. The FIRST is the worked example (0); the other 5 are the test. They follow the order of the text: question 1 about the start, the last about the end, each based on a different paragraph. Mix question kinds: a detail, the writer's opinion or attitude, the meaning of a word or phrase in context ("In paragraph 3, 'X' means…"), what a person thinks, the purpose of a paragraph, and the main idea of the whole text (that one last).
"q": a question or an unfinished sentence to complete. "options": exactly 4 options, similar in length. "answer": the index (0–3) of the right one.
Only one option is right according to the text, and it is PARAPHRASED, not copied. The three wrong ones are tempting: they reuse words from the text, say something true but not asked, say something the text does not say, or go too far.`;
  if (kind === "gaps")
    return `${HEAD}${t}

THIS PART: gapped text with removed sentences.
Write the article (420–520 words, 5–7 paragraphs), then take out exactly 6 whole sentences. In "paragraphs", put a marker where each removed sentence was: [0], [1], [2], [3], [4], [5], in that order through the text, each EXACTLY once, standing alone between two sentences or at the end of a paragraph, like "…in the last decade. [2] Yet this practice has a purpose." Gap [0] is the worked example and comes in the first or second paragraph. Never put two gaps next to each other.
"sentences": exactly 6, the removed sentence for gap 0, 1, 2, 3, 4, 5 in that order. Each must fit ONLY its own gap: tie it to the text around the gap with reference words and links (this, these, such, she, However, Moreover, a similar…, an example…), so the student can prove the answer from the sentence before and the one after.
"extra": exactly 2 more sentences on the same topic that fit NO gap: they mention people, words or ideas from the text, but their grammar or logic does not join the text around any gap.`;
  return `${HEAD}${t}

THIS PART: complete the summary.
"paragraphs": the article, 420–500 words in 5–6 paragraphs.
"summary": a summary of the whole article in 100–140 words, in the same order as the article, written in different words. It has exactly 6 gaps marked [0], [1], [2], [3], [4], [5] in that order, each EXACTLY once. Gap [0] is the worked example and comes in the first sentence.
"gaps": exactly 6, one for each gap in order. "options": exactly 4 single words or short phrases (1–3 words), the same part of speech and all grammatically fitting the gap, so only the meaning decides. "answer": the index (0–3) of the right one, which is a word or phrase from the article or a close synonym of it. The wrong ones are tempting: words from elsewhere in the text, near-synonyms with the wrong meaning or a different collocation, or the opposite idea.`;
}

// ---------- reading Claude's answer into a part ----------

const str = (x: unknown) => (typeof x === "string" ? x.trim() : "");
const arr = (x: unknown) => (Array.isArray(x) ? x : []) as Record<string, unknown>[];
const strArr = (x: unknown) => (Array.isArray(x) ? x : []).map(str).filter(Boolean);
const idx = (x: unknown, n: number) => { const v = Math.round(Number(x)); return Number.isFinite(v) && v >= 0 && v < n ? v : -1; };

function shuffle<T>(a: T[]): T[] {
  const b = a.slice();
  for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; }
  return b;
}

// Splits "…text [2] more text…" into strings and gaps; null unless gaps 0–5 each appear exactly once.
export function splitGaps(s: string): Bit[] | null {
  const out: Bit[] = [];
  let last = 0;
  for (const m of s.matchAll(/\[(\d)\]/g)) {
    const n = Number(m[1]);
    if (n > 5) return null;
    out.push(s.slice(last, m.index), { gap: n });
    last = m.index! + m[0].length;
  }
  out.push(s.slice(last));
  return out.filter((b) => b !== "") as Bit[];
}
const gapsOk = (bits: Bit[][]) => {
  const ns = bits.flat().filter((b): b is { gap: number } => typeof b !== "string").map((b) => b.gap);
  return ns.length === 6 && [0, 1, 2, 3, 4, 5].every((n) => ns.filter((x) => x === n).length === 1);
};

// A list A–H: A is the example's, B–H the five answers and two extras in random order.
function lettered(example: string, answers: string[], extra: string[]) {
  const rest = shuffle([...answers.map((t, i) => ({ t, i })), ...extra.map((t) => ({ t, i: -1 }))]);
  const list = [example, ...rest.map((r) => r.t)];
  const key = [0, ...answers.map((_, i) => 1 + rest.findIndex((r) => r.i === i))];
  return { list, key };
}

// Options shuffled, with the right one followed.
function mixed(opts: string[], answer: number) {
  const order = shuffle(opts.map((_, i) => i));
  return { opts: order.map((i) => opts[i]), key: order.indexOf(answer) };
}

// Turns Claude's JSON into a part, or throws when it does not have the shape the exam needs.
export function buildPart(kind: VbeKind, d: unknown): VbePart {
  const o = (d && typeof d === "object" ? d : {}) as Record<string, unknown>;
  const title = str(o.title);
  const about = str(o.about).replace(/\.$/, "") || "this topic";
  const bad = () => new Error("This part came out in the wrong shape.");
  if (kind === "headings") {
    const ps = arr(o.paragraphs).map((p) => ({ text: str(p.text), heading: str(p.heading), why: str(p.why) })).filter((p) => p.text && p.heading);
    const extra = strArr(o.extra);
    if (ps.length < 6 || extra.length < 2) throw bad();
    const six = ps.slice(0, 6);
    const { list, key } = lettered(six[0].heading, six.slice(1).map((p) => p.heading), extra.slice(0, 2));
    return { kind, title, about, paras: six.map((p) => p.text), list, key, why: six.map((p) => p.why) };
  }
  if (kind === "mcq") {
    const paras = strArr(o.paragraphs);
    const qs = arr(o.questions).map((q) => ({ q: str(q.q), options: strArr(q.options), answer: idx(q.answer, 4), why: str(q.why) })).filter((q) => q.q && q.options.length === 4 && q.answer >= 0);
    if (!paras.length || qs.length < 6) throw bad();
    const six = qs.slice(0, 6).map((q) => ({ ...q, ...mixed(q.options, q.answer) }));
    return { kind, title, about, paras, qs: six.map((q) => ({ q: q.q, opts: q.opts })), key: six.map((q) => q.key), why: six.map((q) => q.why) };
  }
  if (kind === "gaps") {
    const bits = strArr(o.paragraphs).map(splitGaps);
    const sents = arr(o.sentences).map((s) => ({ text: str(s.text), why: str(s.why) })).filter((s) => s.text);
    const extra = strArr(o.extra);
    if (!bits.length || bits.some((b) => !b) || !gapsOk(bits as Bit[][]) || sents.length < 6 || extra.length < 2) throw bad();
    const { list, key } = lettered(sents[0].text, sents.slice(1, 6).map((s) => s.text), extra.slice(0, 2));
    return { kind, title, about, paras: bits as Bit[][], list, key, why: sents.slice(0, 6).map((s) => s.why) };
  }
  const paras = strArr(o.paragraphs);
  const summary = splitGaps(str(o.summary));
  const gaps = arr(o.gaps).map((g) => ({ options: strArr(g.options), answer: idx(g.answer, 4), why: str(g.why) })).filter((g) => g.options.length === 4 && g.answer >= 0);
  if (!paras.length || !summary || !gapsOk([summary]) || gaps.length < 6) throw bad();
  const six = gaps.slice(0, 6).map((g) => ({ ...g, ...mixed(g.options, g.answer) }));
  return { kind, title, about, paras, summary, opts: six.map((g) => g.opts), key: six.map((g) => g.key), why: six.map((g) => g.why) };
}

// The answer shown for an item: a letter for the lists, the letter and option for multiple choice, the word for the summary.
export function answerLabel(p: VbePart, item: number, choice: number) {
  if (p.kind === "headings" || p.kind === "gaps") return `${LETTERS[choice]} · ${p.list[choice]}`;
  if (p.kind === "mcq") return `${LETTERS[choice]} ${p.qs[item].opts[choice]}`;
  return p.opts[item][choice];
}

// Points: the whole test, and each part.
export function score(t: VbeTest) {
  const per = t.parts.map((p, k) => (p ? t.picks[k].filter((c, i) => c === p.key[i + 1]).length : 0));
  return { per, total: per.reduce((a, b) => a + b, 0) };
}

// All the texts, for "Learn its words".
export function allText(t: VbeTest) {
  return t.parts.filter((p): p is VbePart => !!p).map((p) => {
    const body = p.kind === "gaps" ? p.paras.map((b) => b.map((x) => (typeof x === "string" ? x : p.list[p.key[x.gap]] + " ")).join("")).join("\n\n") : p.paras.join("\n\n");
    return `${p.title}\n\n${body}`;
  }).join("\n\n");
}

export function isTest(x: unknown): x is VbeTest {
  const t = x as VbeTest;
  return !!t && typeof t === "object" && t.v === 2 && Array.isArray(t.parts) && t.parts.length === 4 && Array.isArray(t.picks) && t.picks.length === 4;
}
