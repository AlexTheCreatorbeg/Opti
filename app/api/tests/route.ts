import { createTest, listTests, notionFail } from "@/lib/notion";
import { subjectFor } from "@/lib/subjectStore";
import { cleanTest } from "@/lib/testStore";

// GET /api/tests lists the Tests database, soonest first.
export async function GET() {
  try {
    return Response.json({ tests: await listTests() });
  } catch (e) {
    return notionFail(e, "Reading Tests from Notion");
  }
}

// POST /api/tests makes a test: its subject, name, date and the homework it covers.
// A test added on the Calendar has no homework yet; its topics are picked later.
// The Tests database is made in OPTI the first time.
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const s = await subjectFor(typeof b.subject === "string" ? b.subject : null);
  const t = cleanTest(b);
  if (!s || !t.name) return Response.json({ code: "bad_request", error: "Give the test a name and a subject." }, { status: 400 });
  try {
    return Response.json({ test: await createTest({ ...t, subject: s.code, name: t.name }) });
  } catch (e) {
    return notionFail(e, "Saving the test");
  }
}
