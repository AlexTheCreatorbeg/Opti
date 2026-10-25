import { notionFail, pageContent } from "@/lib/notion";

// GET /api/pages?ids=a,b returns those pages as Markdown, in the same order.
// Used for task and note bodies alike.
export async function GET(req: Request) {
  const ids = (new URL(req.url).searchParams.get("ids") || "").split(",").filter((x) => /^[0-9a-f-]{32,36}$/i.test(x)).slice(0, 12);
  if (!ids.length) return Response.json({ code: "bad_request" }, { status: 400 });
  try {
    const pages = await Promise.all(ids.map(async (id) => ({ id, ...(await pageContent(id)) })));
    return Response.json({ pages });
  } catch (e) {
    return notionFail(e, "Reading Notion");
  }
}
