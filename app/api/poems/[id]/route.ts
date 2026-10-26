import { notionFail, trashPage, updatePoem } from "@/lib/notion";
import { cleanPoem } from "@/lib/poemStore";

// PATCH /api/poems/:id changes a poem: its text, hints, reciting day or progress.
// count is the number of stanzas, for the Learned column when only progress changes.
export async function PATCH(req: Request, ctx: RouteContext<"/api/poems/[id]">) {
  const { id } = await ctx.params;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const x = cleanPoem(b);
  if (!Object.keys(x).length) return Response.json({ code: "bad_request" }, { status: 400 });
  const count = Number.isInteger(b.count) ? (b.count as number) : undefined;
  try {
    return Response.json({ poem: await updatePoem(id, { ...x, count }) });
  } catch (err) {
    return notionFail(err, "Saving the poem");
  }
}

// DELETE /api/poems/:id moves the poem to Notion's trash.
export async function DELETE(_req: Request, ctx: RouteContext<"/api/poems/[id]">) {
  const { id } = await ctx.params;
  try {
    await trashPage(id);
    return Response.json({ ok: true });
  } catch (err) {
    return notionFail(err, "Deleting the poem");
  }
}
