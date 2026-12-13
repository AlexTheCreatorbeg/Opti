import "server-only";
import { SUBJECTS, findSubject, type Subject } from "./subjects";

// Opti solves maths only, so the server accepts only Maths. Other subjects' rows stay in Notion.
const ONLY = SUBJECTS.filter((s) => s.code === "MTH");

export async function allSubjects(): Promise<Subject[]> {
  return ONLY;
}

export async function subjectFor(code: string | undefined | null) {
  return (code && findSubject(ONLY, code)) || null;
}
