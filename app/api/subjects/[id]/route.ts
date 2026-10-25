import { notionFail, trashPage, updateSubject } from "@/lib/notion";
import { allSubjects, cleanSubject, forgetSubjects } from "@/lib/subjectStore";
import type { Subject } from "@/lib/subjects";

// PATCH /api/subjects/:id changes one of the student's subjects. Its code stays
// the same, so the homework and notes filed under it keep their subject.
export async function PATCH(req: Request, ctx: RouteContext<"/api/subjects/[id]">) {
  const { id } = await ctx.params;
  const b = (await req.json().catch(() => ({}))) as Partial<Subject>;
  try {
    const all = await allSubjects(true);
    const mine = all.find((s) => s.id === id);
    if (!mine) return Response.json({ code: "not_found", error: "That subject isn't in Notion any more." }, { status: 404 });
    const clean = cleanSubject({ ...b, code: mine.code }, all.filter((s) => s.id !== id));
    if (typeof clean === "string") return Response.json({ code: "bad_request", error: clean }, { status: 400 });
    const subject = await updateSubject(id, clean);
    forgetSubjects();
    return Response.json({ subject });
  } catch (e) {
    return notionFail(e, "Saving the subject to Notion");
  }
}

// DELETE /api/subjects/:id moves the subject's row to Notion's trash. Its homework
// and notes stay in Notion.
export async function DELETE(_req: Request, ctx: RouteContext<"/api/subjects/[id]">) {
  const { id } = await ctx.params;
  try {
    if (!(await allSubjects(true)).some((s) => s.id === id)) return Response.json({ code: "not_found", error: "That subject isn't in Notion any more." }, { status: 404 });
    await trashPage(id);
    forgetSubjects();
    return Response.json({ ok: true });
  } catch (e) {
    return notionFail(e, "Deleting the subject");
  }
}
