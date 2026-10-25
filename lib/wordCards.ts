// Word flashcards made by Claude from dropped material: the student sees synonyms, a
// definition, a sentence with a gap or the Lithuanian word, and types the English word.
// Claude marks each word's part of speech, shown on the front as (n.), (v.), (adj.)…

import { hintFor, synonymCard, type HintStyle } from "./srs";

export type WordKind = "synonym" | "definition" | "gap" | "translation";
export const WORD_KINDS: { key: WordKind; name: string; desc: string; eg: string }[] = [
  { key: "synonym", name: "Synonym", desc: "See one or a few synonyms, type the word", eg: "crucial, key, central (adj.) · p______" },
  { key: "definition", name: "Definition", desc: "See the definition, type the word", eg: "of great importance in how something develops (adj.)" },
  { key: "gap", name: "Gap", desc: "See a sentence with a gap, type the word that fits", eg: "She played a ______ role in the talks. (adj.)" },
  { key: "translation", name: "Translation", desc: "See the word in Lithuanian, type it in English", eg: "lemiamas (adj.) → English" },
];

export const POS = ["noun", "verb", "adjective", "adverb", "phrasal verb", "idiom", "phrase", "preposition", "conjunction", "other"] as const;
export const POS_SHORT: Record<string, string> = { noun: "n.", verb: "v.", adjective: "adj.", adverb: "adv.", "phrasal verb": "phr. v.", idiom: "idiom", phrase: "phrase", preposition: "prep.", conjunction: "conj.", other: "" };

export interface WordItem {
  word: string; // the English dictionary form
  pos: string; // one of POS
  synonyms: string[];
  definition: string;
  sentence: string; // a sentence with the word replaced by ______
  form: string; // the exact form that fills the gap
  lt: string; // Lithuanian translation
  example: string;
  tip: string;
}

const GAP = /_{3,}/;
const tag = (pos: string) => (POS_SHORT[pos] ?? pos).trim();

// One card of the chosen kind. The typed answer is the word (the gap's own form for Gap).
export function wordCard(w: WordItem, kind: WordKind, hint: HintStyle) {
  const p = tag(w.pos);
  const pos = p ? ` *(${p})*` : "";
  const word = w.word.trim();
  const form = (w.form || word).trim();
  const back = [
    `**${word}**${pos}`,
    w.definition.trim(),
    kind === "gap" && w.sentence ? "> " + w.sentence.replace(GAP, `**${form}**`) : w.example.trim() ? "> " + w.example.trim() : "",
    w.lt.trim() && kind !== "translation" ? "**LT:** " + w.lt.trim() : "",
    w.tip.trim() ? "**Tip:** " + w.tip.trim() : "",
  ].filter(Boolean).join("\n\n");
  if (kind === "synonym") return { ...synonymCard({ word, pos: p, synonyms: w.synonyms, definition: w.definition, example: w.example, tip: w.tip }, hint), back };
  const answer = kind === "gap" ? form : word;
  const h = hintFor(answer, hint);
  const tail = pos + (h ? " · " + h : "");
  const front =
    kind === "definition" ? w.definition.trim() + tail
    : kind === "gap" ? (GAP.test(w.sentence) ? w.sentence.trim() : w.sentence.trim() + " ______") + tail
    : `**${w.lt.trim()}**${pos} → English${h ? " · " + h : ""}`;
  return { front, back, answer };
}

// The kind that best fits the material, offered first: Lithuanian words for Translation,
// whole sentences for Gap, a short word list for Synonym.
export function suggestKind(text: string): WordKind {
  const t = text.trim();
  if (/[ąčęėįšųūž]/i.test(t)) return "translation";
  const sentences = t.split(/[.!?]\s/).filter((s) => s.split(/\s+/).length > 6).length;
  return sentences >= 3 ? "gap" : "synonym";
}
