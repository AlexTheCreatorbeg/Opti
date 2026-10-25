import { createCard, listCards, notionFail } from "@/lib/notion";
import { cleanCard } from "@/lib/cardStore";
import type { FlashCard } from "@/lib/srs";

// Vercel's free plan stops a request after 300 s (its maximum); a big import takes a while.
export const maxDuration = 300;

// GET /api/cards lists every flashcard, oldest first.
export async function GET() {
  try {
    return Response.json({ cards: await listCards() });
  } catch (e) {
    return notionFail(e, "Reading Flashcards from Notion");
  }
}

// POST /api/cards {cards: [...]} adds up to 40 cards. The Flashcards database is made
// in OPTI the first time. Answers with the cards made, so a partial failure keeps them.
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { cards?: unknown };
  const list = (Array.isArray(b.cards) ? b.cards : []).slice(0, 40).map((x) => cleanCard((x || {}) as Record<string, unknown>));
  if (!list.length || list.some((c) => !c.front?.trim())) return Response.json({ code: "bad_request", error: "Every card needs a front." }, { status: 400 });
  const made: FlashCard[] = [];
  try {
    // The first one alone, so the database is made once; then three at a time (Notion's pace).
    made.push(await createCard({ ...list[0], front: list[0].front!, deck: list[0].deck || "Default" }));
    for (let i = 1; i < list.length; i += 3) {
      const part = await Promise.all(list.slice(i, i + 3).map((c) => createCard({ ...c, front: c.front!, deck: c.deck || "Default" })));
      made.push(...part);
    }
    return Response.json({ cards: made });
  } catch (e) {
    if (!made.length) return notionFail(e, "Saving the cards");
    console.error("[notion] adding cards stopped early:", e);
    return Response.json({ cards: made, error: `Notion stopped after ${made.length} cards. Try again for the rest.` }, { status: 207 });
  }
}
