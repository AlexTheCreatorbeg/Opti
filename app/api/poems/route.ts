import { createPoem, listPoems, notionFail } from "@/lib/notion";
import { cleanPoem } from "@/lib/poemStore";

// GET /api/poems lists the poems being learned by heart, newest first.
export async function GET() {
  try {
    return Response.json({ poems: await listPoems() });
  } catch (e) {
    return notionFail(e, "Reading Poems from Notion");
  }
}

// POST /api/poems adds a poem. The Poems database is made in OPTI the first time.
export async function POST(req: Request) {
  const x = cleanPoem((await req.json().catch(() => ({}))) as Record<string, unknown>);
  if (!x.stanzas) return Response.json({ code: "bad_request", error: "The poem has no text." }, { status: 400 });
  try {
    return Response.json({ poem: await createPoem({ ...x, stanzas: x.stanzas }) });
  } catch (err) {
    return notionFail(err, "Saving the poem");
  }
}
