import "server-only";
import { listCustomSubjects } from "./notion";
import { me } from "./session";
import { BUILTIN_CODES, CODE_RE, CUSTOM_KINDS, SUBJECTS, findSubject, type Feature, type Subject } from "./subjects";

// Every subject the server accepts: the built-in five plus the student's own from
// Notion, kept for a short while so each request doesn't re-read Notion. One list per account.
const cache = new Map<string, { at: number; list: Subject[] }>();

export async function allSubjects(fresh = false): Promise<Subject[]> {
  if (!process.env.NOTION_TOKEN) return SUBJECTS;
  const { email } = await me();
  const hit = cache.get(email);
  if (!fresh && hit && Date.now() - hit.at < 30_000) return hit.list;
  const custom = await listCustomSubjects();
  const list = SUBJECTS.concat(custom.filter((s) => !BUILTIN_CODES.has(s.code)));
  cache.set(email, { at: Date.now(), list });
  return list;
}

export const forgetSubjects = () => cache.clear();

// If Notion can't be read, the built-in subjects still work.
export async function subjectFor(code: string | undefined | null) {
  if (!code) return null;
  return findSubject(await allSubjects().catch(() => SUBJECTS), code) || null;
}

// Checks a subject sent by the editor. Returns the cleaned subject, or the problem in words.
export function cleanSubject(b: Partial<Subject>, others: Subject[]): Omit<Subject, "id"> | string {
  const name = String(b.name || "").trim().slice(0, 40);
  const code = String(b.code || "").trim().toUpperCase();
  if (!name) return "Give the subject a name.";
  if (!CODE_RE.test(code)) return "The short code needs 2 to 5 letters or digits, e.g. BIO.";
  if (others.some((s) => s.code === code)) return `${code} is already used by another subject. Pick a different code.`;
  if (others.some((s) => s.name.toLowerCase() === name.toLowerCase())) return `You already have a subject called ${name}.`;
  const kind = CUSTOM_KINDS.some((k) => k.key === b.kind) ? b.kind! : null;
  if (!kind) return "Pick what kind of subject it is.";
  const features = (Array.isArray(b.features) ? b.features : []).filter((f): f is Feature => f === "solve" || f === "conspect" || f === "cards");
  if (!features.length) return "Switch on at least one feature.";
  return {
    code,
    name,
    kind,
    features: [...new Set(features)],
    lang: b.lang === "en" ? "en" : "lt",
    color: /^#[0-9a-f]{6}$/i.test(String(b.color || "")) ? String(b.color) : "#9aa3ad",
    tt: String(b.tt || "").trim().slice(0, 40),
    notes: String(b.notes || "").trim().slice(0, 1000),
    mode: b.mode === "explore" ? "explore" : "school",
  };
}
