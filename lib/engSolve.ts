// English Solve: four skills instead of one answer. Vocabulary (words from material, practised
// by typing them and saved to Flashcards), Reading (a VBE-style reading paper, see vbeReading.ts), Writing
// (a VBE essay task from Opti, written in one go or part by part, then marked: lib/engWriting.ts)
// and Exercises (the general Solve).

import type { WordItem } from "./wordCards";

export type EngSkill = "vocab" | "reading" | "writing" | "exercises";
export const ENG_SKILLS: { key: EngSkill; name: string; desc: string }[] = [
  { key: "vocab", name: "Vocabulary", desc: "Hard words from your material, practised by typing them, then kept in Flashcards" },
  { key: "reading", name: "Reading", desc: "A full VBE-style reading test made the moment you press it: 4 parts, 20 points, checked for you" },
  { key: "writing", name: "Writing", desc: "Opti gives you a VBE essay task and its structure; write it in one go or part by part and get your score" },
  { key: "exercises", name: "Exercises", desc: "Any exercise from a photo or text: grammar, vocabulary, reading or writing, solved" },
];

// ---------- Kept on this device ----------

export interface EngVocab { title: string; words: WordItem[] }

export const ENG_KEYS = {
  vocab: "opti-eng-vocab", // the last word list
  reading: "opti-eng-reading-vbe", // the reading test being done
  skill: "opti-eng-skill", // the skill last open
} as const;

export const VOCAB_DECK = "English::Vocabulary";

export const words = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);
