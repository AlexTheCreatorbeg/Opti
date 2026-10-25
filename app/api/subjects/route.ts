import { createSubject, notionFail } from "@/lib/notion";
import { allSubjects, cleanSubject, forgetSubjects } from "@/lib/subjectStore";
import type { Subject } from "@/lib/subjects";

// GET /api/subjects lists the student's own subjects (the built-in five live in the app).
export async function GET() {
  try {
    return Response.json({ subjects: (await allSubjects(true)).filter((s) => s.id) });
  } catch (e) {
    return notionFail(e, "Reading your subjects from Notion");
  }
}

// POST /api/subjects makes a new subject (and the Subjects database, the first time).
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as Partial<Subject>;
  try {
    const clean = cleanSubject(b, await allSubjects(true));
    if (typeof clean === "string") return Response.json({ code: "bad_request", error: clean }, { status: 400 });
    const subject = await createSubject(clean);
    forgetSubjects();
    return Response.json({ subject });
  } catch (e) {
    return notionFail(e, "Saving the subject to Notion");
  }
}
