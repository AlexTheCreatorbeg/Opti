import "server-only";
import { DEV_KINDS, DEV_STATUSES, type DevFields, type DevKind, type DevStatus } from "./devlog";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : undefined);

// The fields of a Dev log entry sent by the browser, cleaned. Anything missing or wrong is left out.
export function cleanDev(b: Record<string, unknown>): DevFields {
  const out: DevFields = {};
  const title = str(b.title, 300);
  if (title !== undefined) out.title = title;
  if (DEV_KINDS.includes(b.kind as DevKind)) out.kind = b.kind as DevKind;
  if (DEV_STATUSES.includes(b.status as DevStatus)) out.status = b.status as DevStatus;
  const note = str(b.note, 4000);
  if (note !== undefined) out.note = note;
  if (b.done === null || (typeof b.done === "string" && DATE.test(b.done))) out.done = b.done as string | null;
  return out;
}
