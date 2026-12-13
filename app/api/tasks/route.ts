import { listTasks, notionFail } from "@/lib/notion";

// GET /api/tasks lists every row of the Homework database, oldest first.
export async function GET() {
  try {
    return Response.json({ tasks: await listTasks() });
  } catch (e) {
    return notionFail(e, "Reading Homework from Notion");
  }
}
