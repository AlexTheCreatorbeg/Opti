import "server-only";
import type { TestFields } from "./notion";

const ID = /^[0-9a-f-]{32,36}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// The fields of a test sent by the Tests tab, cleaned. Anything missing or wrong is left out.
export function cleanTest(b: Record<string, unknown>): TestFields {
  const ids = (x: unknown, max: number) => (Array.isArray(x) ? [...new Set(x.filter((v): v is string => typeof v === "string" && ID.test(v)))].slice(0, max) : undefined);
  const out: TestFields = {};
  if (typeof b.name === "string") out.name = b.name.trim().slice(0, 120);
  if (b.date === null || (typeof b.date === "string" && DATE.test(b.date))) out.date = b.date as string | null;
  if (b.status === "Upcoming" || b.status === "Done") out.status = b.status;
  if (typeof b.grade === "string") out.grade = b.grade.trim().slice(0, 40);
  if (Array.isArray(b.topics)) out.topics = b.topics.filter((x): x is string => typeof x === "string").map((x) => x.replace(/\|/g, "/").trim().slice(0, 80)).filter(Boolean).slice(0, 20);
  const tasks = ids(b.taskIds, 90);
  if (tasks) out.taskIds = tasks;
  const notes = ids(b.noteIds, 90);
  if (notes) out.noteIds = notes;
  return out;
}
