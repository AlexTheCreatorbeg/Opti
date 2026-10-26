import { cleanDev } from "@/lib/devStore";
import { createDev, listDev, notionFail } from "@/lib/notion";

// GET /api/devlog lists the dev log: features, ideas and fixes for Opti, newest first.
export async function GET() {
  try {
    return Response.json({ items: await listDev() });
  } catch (e) {
    return notionFail(e, "Reading the Dev log from Notion");
  }
}

// POST /api/devlog adds an entry. The Dev log database is made in OPTI the first time.
export async function POST(req: Request) {
  const x = cleanDev((await req.json().catch(() => ({}))) as Record<string, unknown>);
  if (!x.title) return Response.json({ code: "bad_request", error: "Write what it is first." }, { status: 400 });
  try {
    return Response.json({ item: await createDev({ ...x, title: x.title }) });
  } catch (e) {
    return notionFail(e, "Saving to the Dev log");
  }
}
