import { createEvent, listEvents, notionFail } from "@/lib/notion";
import { cleanEvent } from "@/lib/eventStore";

// GET /api/events lists the Events database, soonest first.
export async function GET() {
  try {
    return Response.json({ events: await listEvents() });
  } catch (e) {
    return notionFail(e, "Reading Events from Notion");
  }
}

// POST /api/events adds a school event, trip, deadline or day off.
// The Events database is made in OPTI the first time.
export async function POST(req: Request) {
  const e = cleanEvent((await req.json().catch(() => ({}))) as Record<string, unknown>);
  if (!e.name || !e.date) return Response.json({ code: "bad_request", error: "Give the event a name and a date." }, { status: 400 });
  try {
    return Response.json({ event: await createEvent({ ...e, name: e.name, date: e.date }) });
  } catch (err) {
    return notionFail(err, "Saving the event");
  }
}
