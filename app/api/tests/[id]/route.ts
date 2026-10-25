import { notionFail, trashPage, updateTest } from "@/lib/notion";
import { cleanTest } from "@/lib/testStore";

// PATCH /api/tests/:id changes a test: name, date, status, grade, topics, tasks or its notes.
export async function PATCH(req: Request, ctx: RouteContext<"/api/tests/[id]">) {
  const { id } = await ctx.params;
  const t = cleanTest((await req.json().catch(() => ({}))) as Record<string, unknown>);
  if (!Object.keys(t).length || t.name === "" || (t.taskIds && !t.taskIds.length)) return Response.json({ code: "bad_request" }, { status: 400 });
  try {
    return Response.json({ test: await updateTest(id, t) });
  } catch (e) {
    return notionFail(e, "Saving the test");
  }
}

// DELETE /api/tests/:id moves the test to Notion's trash. Its notes stay in the Notebook.
export async function DELETE(_req: Request, ctx: RouteContext<"/api/tests/[id]">) {
  const { id } = await ctx.params;
  try {
    await trashPage(id);
    return Response.json({ ok: true });
  } catch (e) {
    return notionFail(e, "Deleting the test");
  }
}
