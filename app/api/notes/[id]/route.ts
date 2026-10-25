import { notionFail, renameNote, trashPage } from "@/lib/notion";

// PATCH /api/notes/:id renames a Notebook page: {title}.
export async function PATCH(req: Request, ctx: RouteContext<"/api/notes/[id]">) {
  const { id } = await ctx.params;
  const b = (await req.json().catch(() => ({}))) as { title?: string };
  const title = typeof b.title === "string" ? b.title.replace(/\s+/g, " ").trim().slice(0, 200) : "";
  if (!title) return Response.json({ code: "bad_request" }, { status: 400 });
  try {
    await renameNote(id, title);
    return Response.json({ ok: true, title });
  } catch (e) {
    return notionFail(e, "Renaming the note");
  }
}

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
