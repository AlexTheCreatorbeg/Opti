import { notionFail, trashPage } from "@/lib/notion";

// DELETE /api/notes/:id moves a Notebook page to Notion's trash (restorable there).
export async function DELETE(_req: Request, ctx: RouteContext<"/api/notes/[id]">) {
  const { id } = await ctx.params;
  try {
    await trashPage(id);
    return Response.json({ ok: true });
  } catch (e) {
    return notionFail(e, "Deleting the note");
  }
}
