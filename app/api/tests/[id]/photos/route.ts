import { addTestPhoto, notionFail, removeTestPhoto, testPhotos } from "@/lib/notion";

const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };
const BLOCK = /^[0-9a-f-]{32,36}$/i;
const MAX_TEST_PHOTOS = 6;

// GET /api/tests/:id/photos lists the photos added to a test.
export async function GET(_req: Request, ctx: RouteContext<"/api/tests/[id]/photos">) {
  const { id } = await ctx.params;
  try {
    return Response.json({ photos: await testPhotos(id) });
  } catch (e) {
    return notionFail(e, "Reading the test's photos");
  }
}

// POST /api/tests/:id/photos adds one: {data (base64), mediaType}. The browser shrinks it
// first, so it stays well under Vercel's 4.5 MB request limit.
export async function POST(req: Request, ctx: RouteContext<"/api/tests/[id]/photos">) {
  const { id } = await ctx.params;
  const b = (await req.json().catch(() => ({}))) as { data?: unknown; mediaType?: unknown };
  const ext = TYPES[b.mediaType as string];
  if (typeof b.data !== "string" || !b.data || !ext) return Response.json({ code: "bad_request", error: "That isn't a photo." }, { status: 400 });
  const buf = Buffer.from(b.data, "base64");
  if (buf.length > 4 * 1024 * 1024) return Response.json({ code: "bad_request", error: "That photo is too big." }, { status: 400 });
  try {
    if ((await testPhotos(id)).length >= MAX_TEST_PHOTOS) return Response.json({ code: "bad_request", error: `Up to ${MAX_TEST_PHOTOS} photos per test.` }, { status: 400 });
    return Response.json({ photos: await addTestPhoto(id, buf, b.mediaType as string, `test-photo.${ext}`) });
  } catch (e) {
    return notionFail(e, "Adding the photo");
  }
}

// DELETE /api/tests/:id/photos takes one off: {id} of its image block.
export async function DELETE(req: Request, ctx: RouteContext<"/api/tests/[id]/photos">) {
  const { id } = await ctx.params;
  const b = (await req.json().catch(() => ({}))) as { id?: unknown };
  if (typeof b.id !== "string" || !BLOCK.test(b.id)) return Response.json({ code: "bad_request" }, { status: 400 });
  try {
    const photos = await removeTestPhoto(id, b.id);
    if (!photos) return Response.json({ code: "conflict", error: "That photo is already gone." }, { status: 409 });
    return Response.json({ photos });
  } catch (e) {
    return notionFail(e, "Removing the photo");
  }
}
