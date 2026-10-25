import { listTasks, notionFail, trashPage } from "@/lib/notion";
import { subjectFor } from "@/lib/subjectStore";

// Vercel's free plan stops a request after 300 s (its maximum); deleting many tasks one by one can take a while.
export const maxDuration = 300;

// GET /api/tasks lists every row of the Homework database, oldest first.
export async function GET() {
  try {
    return Response.json({ tasks: await listTasks() });
  } catch (e) {
    return notionFail(e, "Reading Homework from Notion");
  }
}

// DELETE /api/tasks?subject=MTH moves every task of that subject to Notion's trash (restorable there).
// Answers with the ids that went, so a partial failure still tells the app what's gone.
export async function DELETE(req: Request) {
  const s = await subjectFor(new URL(req.url).searchParams.get("subject"));
  if (!s) return Response.json({ code: "bad_request" }, { status: 400 });
  const removed: string[] = [];
  try {
    const mine = (await listTasks()).filter((t) => t.subject === s.code);
    for (const t of mine) {
      await trashPage(t.id);
      removed.push(t.id);
    }
    return Response.json({ removed });
  } catch (e) {
    if (!removed.length) return notionFail(e, "Deleting the tasks");
    console.error("[notion] clearing tasks stopped early:", e);
    return Response.json({ removed, error: `Deleted ${removed.length} tasks, then Notion stopped. Press it again for the rest.` }, { status: 207 });
  }
}
