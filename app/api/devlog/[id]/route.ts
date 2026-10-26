import { cleanDev } from "@/lib/devStore";
import { notionFail, trashPage, updateDev } from "@/lib/notion";

// PATCH /api/devlog/:id changes an entry: its text, type, note or status.
export async function PATCH(req: Request, ctx: RouteContext<"/api/devlog/[id]">) {
  const { id } = await ctx.params;
  const x = cleanDev((await req.json().catch(() => ({}))) as Record<string, unknown>);
  if (!Object.keys(x).length || x.title === "") return Response.json({ code: "bad_request" }, { status: 400 });
  try {
    return Response.json({ item: await updateDev(id, x) });
  } catch (e) {
    return notionFail(e, "Saving to the Dev log");
  }
}

// DELETE /api/devlog/:id moves the entry to Notion's trash.
export async function DELETE(_req: Request, ctx: RouteContext<"/api/devlog/[id]">) {
  const { id } = await ctx.params;
  try {
    await trashPage(id);
    return Response.json({ ok: true });
  } catch (e) {
    return notionFail(e, "Deleting from the Dev log");
  }
}
