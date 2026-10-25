import { listCustomSubjects, listEvents, listNotes, listTasks, listTests, notionFail, trashPage } from "@/lib/notion";
import { forgetSubjects } from "@/lib/subjectStore";

// Vercel's free plan stops a request after 300 s (its maximum); many pages take a while.
export const maxDuration = 300;

// POST /api/wipe {"confirm":"DELETE"} moves every homework task, Notebook note, own
// subject, test and calendar event to Notion's trash (restorable there for 30 days).
// The databases stay. Answers with how many of each went, so a partial failure still
// says what's gone.
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { confirm?: string };
  if (b.confirm !== "DELETE") return Response.json({ code: "bad_request", error: "Type DELETE to confirm." }, { status: 400 });
  const done = { tasks: 0, notes: 0, subjects: 0, tests: 0, events: 0 };
  try {
    const [tasks, notes, subjects, tests, events] = await Promise.all([listTasks(), listNotes(), listCustomSubjects(), listTests(), listEvents()]);
    const jobs: [keyof typeof done, string][] = [
      ...tests.map((t) => ["tests", t.id] as [keyof typeof done, string]),
      ...events.map((e) => ["events", e.id] as [keyof typeof done, string]),
      ...tasks.map((t) => ["tasks", t.id] as [keyof typeof done, string]),
      ...notes.map((n) => ["notes", n.id] as [keyof typeof done, string]),
      ...subjects.filter((s) => s.id).map((s) => ["subjects", s.id!] as [keyof typeof done, string]),
    ];
    // Three at a time: Notion allows about three requests a second.
    let next = 0;
    const worker = async () => {
      while (next < jobs.length) {
        const [kind, id] = jobs[next++];
        await trashPage(id);
        done[kind]++;
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    forgetSubjects();
    return Response.json({ removed: done });
  } catch (e) {
    forgetSubjects();
    if (!done.tasks && !done.notes && !done.subjects && !done.tests && !done.events) return notionFail(e, "Deleting your Notion data");
    console.error("[notion] wipe stopped early:", e);
    return Response.json({ removed: done, error: "Notion stopped partway. Press Delete again for the rest." }, { status: 207 });
  }
}
