import { createNote, listNotes, notionFail } from "@/lib/notion";
import { subjectFor } from "@/lib/subjectStore";
import type { Card, NoteKind } from "@/lib/types";

// GET /api/notes lists the Notebook database, newest first.
export async function GET() {
  try {
    return Response.json({ notes: await listNotes() });
  } catch (e) {
    return notionFail(e, "Reading the Notebook from Notion");
  }
}

// POST /api/notes saves a conspect, formulas, theory or flashcards to the Notebook.
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { subject?: string; kind?: NoteKind; title?: string; taskId?: string | null; md?: string; cards?: Card[] };
  const s = await subjectFor(b.subject);
  const kind = b.kind && ["formulas", "conspect", "cards", "solution", "review", "mock", "theory"].includes(b.kind) ? b.kind : null;
  const cards = Array.isArray(b.cards) ? b.cards.filter((c) => c && typeof c.q === "string" && typeof c.a === "string").slice(0, 60) : undefined;
  if (!s || !kind || !b.title || (kind === "cards" ? !cards?.length : typeof b.md !== "string" || !b.md.trim()))
    return Response.json({ code: "bad_request" }, { status: 400 });
  try {
    const note = await createNote({ subject: s.code, kind, title: b.title.slice(0, 200), taskId: b.taskId || null, md: b.md?.slice(0, 60000), cards });
    return Response.json({ note });
  } catch (e) {
    return notionFail(e, "Saving to the Notebook");
  }
}
