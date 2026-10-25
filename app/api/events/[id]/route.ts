import { notionFail, trashPage, updateEvent } from "@/lib/notion";
import { cleanEvent } from "@/lib/eventStore";

// PATCH /api/events/:id changes an event: name, kind, dates, subject or note.
export async function PATCH(req: Request, ctx: RouteContext<"/api/events/[id]">) {
  const { id } = await ctx.params;
  const e = cleanEvent((await req.json().catch(() => ({}))) as Record<string, unknown>);
  if (!Object.keys(e).length || e.name === "") return Response.json({ code: "bad_request" }, { status: 400 });
  try {
    return Response.json({ event: await updateEvent(id, e) });
  } catch (err) {
    return notionFail(err, "Saving the event");
  }
}

// DELETE /api/events/:id moves the event to Notion's trash.
export async function DELETE(_req: Request, ctx: RouteContext<"/api/events/[id]">) {
  const { id } = await ctx.params;
  try {
    await trashPage(id);
    return Response.json({ ok: true });
  } catch (err) {
    return notionFail(err, "Deleting the event");
  }
}
