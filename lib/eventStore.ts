import "server-only";
import type { EventFields } from "./notion";
import { CODE_RE } from "./subjects";
import { EVENT_KINDS, type EventKind } from "./types";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

// The fields of an event sent by the Calendar tab, cleaned. Anything missing or wrong is left out.
export function cleanEvent(b: Record<string, unknown>): EventFields {
  const out: EventFields = {};
  if (typeof b.name === "string") out.name = b.name.trim().slice(0, 120);
  if (EVENT_KINDS.includes(b.kind as EventKind)) out.kind = b.kind as EventKind;
  if (typeof b.date === "string" && DATE.test(b.date)) {
    out.date = b.date;
    out.end = typeof b.end === "string" && DATE.test(b.end) && b.end > b.date ? b.end : null;
  }
  if (b.subject === "" || (typeof b.subject === "string" && CODE_RE.test(b.subject))) out.subject = b.subject;
  if (typeof b.note === "string") out.note = b.note.trim().slice(0, 500);
  return out;
}
