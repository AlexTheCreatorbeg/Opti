import { addDevShot, notionFail, removeDevShot } from "@/lib/notion";

const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };

// POST /api/devlog/:id/shots adds a screenshot: {data (base64), mediaType, name}.
// The browser shrinks it first, so one stays well under Vercel's 4.5 MB request limit.
export async function POST(req: Request, ctx: RouteContext<"/api/devlog/[id]/shots">) {
  const { id } = await ctx.params;
  const b = (await req.json().catch(() => ({}))) as { data?: unknown; mediaType?: unknown; name?: unknown };
  const ext = TYPES[b.mediaType as string];
  if (typeof b.data !== "string" || !b.data || !ext) return Response.json({ code: "bad_request", error: "That isn't a picture." }, { status: 400 });
  const buf = Buffer.from(b.data, "base64");
  if (buf.length > 4 * 1024 * 1024) return Response.json({ code: "bad_request", error: "That picture is too big." }, { status: 400 });
  const base = (typeof b.name === "string" ? b.name : "").replace(/\.[a-z0-9]+$/i, "").replace(/[^\w\- ]+/g, "").trim().slice(0, 60) || "screenshot";
  try {
    return Response.json({ item: await addDevShot(id, buf, b.mediaType as string, `${base}.${ext}`) });
  } catch (e) {
    return notionFail(e, "Adding the screenshot");
  }
}

// DELETE /api/devlog/:id/shots takes one off: {index, name}.
export async function DELETE(req: Request, ctx: RouteContext<"/api/devlog/[id]/shots">) {
  const { id } = await ctx.params;
  const b = (await req.json().catch(() => ({}))) as { index?: unknown; name?: unknown };
  if (typeof b.index !== "number" || typeof b.name !== "string") return Response.json({ code: "bad_request" }, { status: 400 });
  try {
    const item = await removeDevShot(id, b.index, b.name);
    if (!item) return Response.json({ code: "conflict", error: "The screenshots changed meanwhile. Close and reopen the Dev log, then try again." }, { status: 409 });
    return Response.json({ item });
  } catch (e) {
    return notionFail(e, "Removing the screenshot");
  }
}
