import { notionFail, setTaskStatus } from "@/lib/notion";
import type { TaskStatus } from "@/lib/types";

const STATUSES: TaskStatus[] = ["To do", "Done", "Not finished"];

// PATCH /api/tasks/:id {status} marks a homework task in Notion.
export async function PATCH(req: Request, ctx: RouteContext<"/api/tasks/[id]">) {
  const { id } = await ctx.params;
  const { status } = (await req.json().catch(() => ({}))) as { status?: TaskStatus };
  if (!status || !STATUSES.includes(status)) return Response.json({ code: "bad_request" }, { status: 400 });
  try {
    await setTaskStatus(id, status);
    return Response.json({ ok: true });
  } catch (e) {
    return notionFail(e, "Updating the task in Notion");
  }
}
