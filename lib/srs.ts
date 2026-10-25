// Spaced repetition the way Anki does it (its SM-2 scheduler with default options):
// new cards go through learning steps, graduate to days, and every review grows the
// interval by the card's ease. Pure functions, used by the browser and the server.

export type CardState = "new" | "learning" | "review" | "relearning";
export type Rating = 1 | 2 | 3 | 4; // Again, Hard, Good, Easy

// One row of the Flashcards database in Notion.
export interface FlashCard {
  id: string;
  url: string;
  deck: string; // "Parent::Child", like Anki
  front: string;
  back: string;
  tags: string[];
  cloze: number; // 0 for a basic card, else the cloze number it asks (c1, c2…)
  answer: string; // when set, the student types this before seeing the back (synonym cards)
  state: CardState;
  due: number; // ms; 0 for new cards
  ivl: number; // days
  ease: number; // 2.5 = 250%
  step: number; // learning step
  reps: number;
  lapses: number;
  suspended: boolean;
  introduced: string | null; // the study day it was first seen, for the new-cards-a-day limit
  last: number | null;
  created: number;
}

export type Sched = Pick<FlashCard, "state" | "due" | "ivl" | "ease" | "step" | "reps" | "lapses" | "introduced" | "last" | "tags">;
export type CardFields = Partial<Omit<FlashCard, "id" | "url" | "created">>;

export const RATING_NAME: Record<Rating, string> = { 1: "Again", 2: "Hard", 3: "Good", 4: "Easy" };

// Anki's defaults.
export const OPTS = {
  learn: [1, 10], // minutes
  relearn: [10],
  graduating: 1, // days
  easy: 4,
  startEase: 2.5,
  minEase: 1.3,
  easyBonus: 1.3,
  hardFactor: 1.2,
  lapseMult: 0,
  maxIvl: 36500,
  leech: 8,
  learnAhead: 20, // minutes: learning cards due this soon may be shown early
  rollover: 4, // a study day starts at 4 am, like Anki
};

const MIN = 60000;
const DAY = 86400000;

// The start of the study day holding t (local time, from 4 am).
export function dayStart(t: number) {
  const d = new Date(t - OPTS.rollover * 3600000);
  d.setHours(OPTS.rollover, 0, 0, 0);
  return d.getTime();
}
export const nextDay = (t: number) => {
  const d = new Date(dayStart(t));
  d.setDate(d.getDate() + 1);
  return d.getTime();
};
export function studyDay(t: number) {
  const d = new Date(dayStart(t));
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
// Midnight-safe "N days after today's start".
const daysAfter = (t: number, n: number) => {
  const d = new Date(dayStart(t));
  d.setDate(d.getDate() + n);
  return d.getTime();
};

function fuzz(ivl: number) {
  if (ivl < 3) return ivl;
  const r = ivl < 7 ? 1 : Math.max(1, Math.round(ivl * 0.05));
  return ivl + Math.round((Math.random() * 2 - 1) * r);
}

// What answering a card with a rating does to its schedule.
export function answer(c: FlashCard, r: Rating, now: number, random = true): Sched {
  const base = { reps: c.reps + 1, lapses: c.lapses, ease: c.ease || OPTS.startEase, ivl: c.ivl, last: now, introduced: c.introduced || studyDay(now), tags: c.tags };
  const graduate = (ivl: number, ease = base.ease): Sched => {
    const d = Math.min(OPTS.maxIvl, Math.max(1, random ? fuzz(ivl) : ivl));
    return { ...base, ease, state: "review", step: 0, ivl: d, due: daysAfter(now, d) };
  };
  const at = (state: CardState, step: number, mins: number): Sched => {
    // A step that reaches past the end of the day turns into days.
    const due = now + mins * MIN;
    return { ...base, state, step, due: mins >= 1440 ? daysAfter(now, Math.round(mins / 1440)) : due };
  };

  if (c.state === "review") {
    const late = Math.max(0, Math.round((dayStart(now) - dayStart(c.due)) / DAY));
    const cur = Math.max(1, c.ivl);
    if (r === 1) {
      const lapses = c.lapses + 1;
      const ease = Math.max(OPTS.minEase, base.ease - 0.2);
      const ivl = Math.max(1, Math.round(cur * OPTS.lapseMult));
      const leech = lapses >= OPTS.leech && (lapses - OPTS.leech) % 4 === 0 && !c.tags.includes("leech");
      const tags = leech ? c.tags.concat("leech") : c.tags;
      if (!OPTS.relearn.length) return { ...base, lapses, ease, ivl, tags, state: "review", step: 0, due: daysAfter(now, ivl) };
      return { ...base, lapses, ease, ivl, tags, state: "relearning", step: 0, due: now + OPTS.relearn[0] * MIN };
    }
    const hard = Math.max(cur + 1, Math.round(cur * OPTS.hardFactor));
    if (r === 2) return graduate(hard, Math.max(OPTS.minEase, base.ease - 0.15));
    const good = Math.max(hard + 1, Math.round((cur + late / 2) * base.ease));
    if (r === 3) return graduate(good);
    return graduate(Math.max(good + 1, Math.round((cur + late) * base.ease * OPTS.easyBonus)), base.ease + 0.15);
  }

  // New, learning and relearning cards walk through their steps.
  const re = c.state === "relearning";
  const steps = re ? OPTS.relearn : OPTS.learn;
  const state: CardState = re ? "relearning" : "learning";
  const step = c.state === "new" ? 0 : Math.min(c.step, steps.length - 1);
  if (r === 1) return at(state, 0, steps[0]);
  if (r === 2) {
    const mins = step === 0 ? (steps.length > 1 ? (steps[0] + steps[1]) / 2 : Math.min(steps[0] * 1.5, steps[0] + 1440)) : steps[step];
    return at(state, step, mins);
  }
  if (r === 3) {
    if (step + 1 < steps.length) return at(state, step + 1, steps[step + 1]);
    return graduate(re ? Math.max(1, c.ivl) : OPTS.graduating);
  }
  return graduate(re ? Math.max(1, c.ivl) + 1 : OPTS.easy);
}

// "<10m", "4d", "1.2mo", "2.1y": what Anki shows above its answer buttons.
export function ivlLabel(ms: number) {
  const m = ms / MIN;
  if (m < 60) return "<" + Math.max(1, Math.round(m)) + "m";
  if (m < 1440) return "<" + Math.round(m / 60) + "h";
  const d = Math.round(m / 1440);
  if (d < 30) return d + "d";
  if (d < 365) return +(d / 30).toFixed(1) + "mo";
  return +(d / 365).toFixed(1) + "y";
}

// How long until each button would show the card again.
export function preview(c: FlashCard, now: number): Record<Rating, string> {
  const out = {} as Record<Rating, string>;
  for (const r of [1, 2, 3, 4] as Rating[]) {
    const s = answer(c, r, now, false);
    out[r] = s.state === "review" ? ivlLabel(s.ivl * DAY) : ivlLabel(s.due - now);
  }
  return out;
}

// Forget: the card starts over as new.
export const resetSched = (c: FlashCard): Sched => ({ state: "new", due: 0, ivl: 0, ease: OPTS.startEase, step: 0, reps: 0, lapses: 0, introduced: null, last: null, tags: c.tags.filter((t) => t !== "leech") });

// ---------- decks ----------

export const SEP = "::";
export const cleanDeck = (d: string) => d.split(SEP).map((x) => x.trim()).filter(Boolean).join(SEP) || "Default";
export const inDeck = (cardDeck: string, deck: string) => cardDeck === deck || cardDeck.startsWith(deck + SEP);
export const leaf = (deck: string) => deck.split(SEP).pop() || deck;

// Every deck name with its parents, sorted like Anki's list.
export function deckTree(names: string[]) {
  const all = new Set<string>();
  for (const n of names) {
    const parts = n.split(SEP);
    for (let i = 1; i <= parts.length; i++) all.add(parts.slice(0, i).join(SEP));
  }
  return [...all].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true }));
}

export interface Limits { newPerDay: number; revPerDay: number }
export const DEFAULT_LIMITS: Limits = { newPerDay: 20, revPerDay: 200 };

export interface Counts { new: number; learn: number; due: number; total: number }

const live = (c: FlashCard, buried: Set<string>) => !c.suspended && !buried.has(c.id);

// The New, Learn and Due numbers of a deck (children included), after today's limits.
export function deckCounts(cards: FlashCard[], deck: string, now: number, lim: Limits, buried: Set<string>, reviewedToday: number): Counts {
  const today = studyDay(now);
  const end = nextDay(now);
  let n = 0, learn = 0, due = 0, introduced = 0, total = 0;
  for (const c of cards) {
    if (!inDeck(c.deck, deck)) continue;
    total++;
    if (c.introduced === today) introduced++;
    if (!live(c, buried)) continue;
    if (c.state === "new") n++;
    else if (c.state === "review") { if (c.due < end) due++; }
    else if (c.due < end) learn++;
  }
  return { new: Math.min(n, Math.max(0, lim.newPerDay - introduced)), learn, due: Math.min(due, Math.max(0, lim.revPerDay - reviewedToday)), total };
}

// The next card to show, like Anki: learning cards that are due, then reviews with
// new cards mixed in, then learning cards due within the next 20 minutes.
export function nextCard(cards: FlashCard[], deck: string, now: number, lim: Limits, buried: Set<string>, reviewedToday: number, shown: number): FlashCard | null {
  const today = studyDay(now);
  const end = nextDay(now);
  const mine = cards.filter((c) => inDeck(c.deck, deck));
  const introduced = mine.filter((c) => c.introduced === today).length;
  const ok = mine.filter((c) => live(c, buried));
  const learning = ok.filter((c) => (c.state === "learning" || c.state === "relearning") && c.due < end).sort((a, b) => a.due - b.due);
  if (learning[0] && learning[0].due <= now) return learning[0];
  const reviews = ok.filter((c) => c.state === "review" && c.due < end).sort((a, b) => a.due - b.due).slice(0, Math.max(0, lim.revPerDay - reviewedToday));
  const news = ok.filter((c) => c.state === "new").sort((a, b) => a.created - b.created || a.cloze - b.cloze).slice(0, Math.max(0, lim.newPerDay - introduced));
  if (reviews.length && news.length) {
    // One new card after every few reviews, spread across the session.
    const every = Math.max(1, Math.round(reviews.length / news.length) + 1);
    return shown % every === every - 1 ? news[0] : reviews[0];
  }
  if (reviews.length) return reviews[0];
  if (news.length) return news[0];
  if (learning[0] && learning[0].due <= now + OPTS.learnAhead * MIN) return learning[0];
  return null;
}

// ---------- cloze ----------

const CLOZE = /\{\{c(\d+)::([\s\S]*?)(?:::([\s\S]*?))?\}\}/g;
export const clozeNumbers = (text: string) => [...new Set([...text.matchAll(CLOZE)].map((m) => +m[1]))].sort((a, b) => a - b);

// The question side hides cloze n; the answer side shows it in bold.
export function clozeSide(text: string, n: number, side: "q" | "a") {
  return text.replace(CLOZE, (_m, k: string, ans: string, hint?: string) => {
    if (+k !== n) return ans;
    return side === "q" ? `**[${hint || "…"}]**` : `**[${ans}]**`;
  });
}

export const cardSides = (c: Pick<FlashCard, "front" | "back" | "cloze">) =>
  c.cloze ? { q: clozeSide(c.front, c.cloze, "q"), a: clozeSide(c.front, c.cloze, "a") + (c.back.trim() ? "\n\n---\n\n" + c.back : "") } : { q: c.front, a: c.back };

// ---------- typed answers and synonym cards ----------

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
export const typedRight = (typed: string, answer: string) => norm(typed) === norm(answer);

// The typed answer letter by letter, each marked right or wrong against the answer.
export function typedDiff(typed: string, answer: string) {
  const t = typed.trim().replace(/\s+/g, " "), a = norm(answer);
  return [...t].map((ch, i) => ({ ch, ok: ch.toLowerCase() === a[i] }));
}

export type HintStyle = "first" | "count" | "none";
export const HINTS: [HintStyle, string][] = [["first", "First letter + blanks (p______)"], ["count", "Number of letters (7 letters)"], ["none", "No hint"]];

// "pivotal" gives p______; a phrase keeps its spaces: "come up with" gives c___ __ ____.
export function hintFor(word: string, style: HintStyle) {
  const w = word.trim().replace(/\s+/g, " ");
  if (!w || style === "none") return "";
  if (style === "count") {
    const n = w.replace(/[\s-]/g, "").length;
    return w.includes(" ") ? `${w.split(" ").length} words, ${n} letters` : `${n} letters`;
  }
  return "`" + w.split(" ").map((x, i) => (i === 0 ? x[0] + "_".repeat(x.length - 1) : "_".repeat(x.length))).join(" ") + "`";
}

export interface Synonym { word: string; pos: string; synonyms: string[]; definition: string; example: string; tip: string }

// Front: 2-3 synonyms, the part of speech and a hint. Back: the word, its meaning,
// an example and a tip. The word itself is what gets typed.
export function synonymCard(s: Synonym, hint: HintStyle) {
  const syn = s.synonyms.map((x) => x.trim()).filter(Boolean).join(", ");
  const pos = s.pos.trim() ? ` *(${s.pos.trim()})*` : "";
  const h = hintFor(s.word, hint);
  const front = syn + pos + (h ? " · " + h : "");
  const back = [
    `**${s.word.trim()}**${pos}`,
    s.definition.trim(),
    s.example.trim() ? "> " + s.example.trim() : "",
    s.tip.trim() ? "**Tip:** " + s.tip.trim() : "",
  ].filter(Boolean).join("\n\n");
  return { front, back, answer: s.word.trim() };
}
