// Notebook titles name the theory, never where it came from ("108 psl., 15, 16").
import { postJson } from "./client";
import { namesPrompt } from "./prompts";

// One " · " part of a title that is only a reference: "108 psl., 15", "p. 12", "13", "3 tasks: …".
const REF = /^(\d+\s*(psl\.?|p\.)?[\s,;.\d)a-z]*|p\.\s*\d+.*|\d+\s*tasks?:.*|task from photo)$/i;
const HAS_REF = /\d+\s*psl\.|\bp\.\s*\d+|^\d+\s*·|^\d+\s+tasks?:/i;

// Whether a title still carries page or exercise numbers.
export const hasRef = (title: string) => HAS_REF.test(title.trim());

// The title with its page and exercise parts dropped; "" when nothing else is left.
export const cleanTitle = (title: string) =>
  title.split(" · ").map((p) => p.trim()).filter((p) => p && !REF.test(p) && !/\d+\s*psl\./i.test(p)).join(" · ");

// Claude names the theory of each note from what it says. Falls back to the cleaned title.
export async function nameNotes(notes: { subject: string; md: string; title?: string }[], lang: "lt" | "en" = "lt"): Promise<string[]> {
  const fallback = notes.map((n) => cleanTitle(n.title || ""));
  try {
    const j = await postJson("/api/claude/json", { kind: "names", prompt: namesPrompt(notes, lang) });
    const names = Array.isArray(j.data?.names) ? (j.data.names as unknown[]) : [];
    return notes.map((_n, i) => (typeof names[i] === "string" && (names[i] as string).trim() ? (names[i] as string).replace(/\s+/g, " ").trim().slice(0, 120) : fallback[i]));
  } catch {
    return fallback;
  }
}
