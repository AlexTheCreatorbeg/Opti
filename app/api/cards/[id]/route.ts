import { notionFail, trashPage, updateCard } from "@/lib/notion";
import { cleanCard } from "@/lib/cardStore";

// PATCH /api/cards/:id changes a card: its text, deck, tags or schedule.
export async function PATCH(req: Request, ctx: RouteContext<"/api/cards/[id]">) {
  const { id } = await ctx.params;
  const c = cleanCard((await req.json().catch(() => ({}))) as Record<string, unknown>);
  if (!Object.keys(c).length || c.front === "") return Response.json({ code: "bad_request" }, { status: 400 });
  try {
    await updateCard(id, c);
    return Response.json({ ok: true });
  } catch (e) {
    return notionFail(e, "Saving the card");
  }
}

// DELETE /api/cards/:id moves the card to Notion's trash.
export async function DELETE(_req: Request, ctx: RouteContext<"/api/cards/[id]">) {
  const { id } = await ctx.params;
  try {
    await trashPage(id);
    return Response.json({ ok: true });
  } catch (e) {
    return notionFail(e, "Deleting the card");
  }
}
