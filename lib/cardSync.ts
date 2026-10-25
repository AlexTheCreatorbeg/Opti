// The Flashcards tab's data in the browser: a copy of every card kept on this device so
// the tab opens at once, and a queue of changes sent to Notion in the background, so
// answering a card never waits for Notion.

import { UiError, getJson, postJson } from "./client";
import { KEYS, lsGet, lsSet } from "./storage";
import { DEFAULT_LIMITS, SEP, cleanDeck, clozeNumbers, inDeck, studyDay, type CardFields, type CardState, type FlashCard, type Limits, type Rating } from "./srs";

export type Pending = Record<string, CardFields | null>; // null: delete

export const loadCache = () => lsGet<FlashCard[] | null>(KEYS.cards, null);
export const saveCache = (cards: FlashCard[]) => lsSet(KEYS.cards, cards);
export const loadPending = () => lsGet<Pending>(KEYS.cardsPending, {});

// Changes not yet in Notion win over what Notion sent.
export function applyPending(cards: FlashCard[], p: Pending) {
  return cards.filter((c) => p[c.id] !== null).map((c) => (p[c.id] ? { ...c, ...p[c.id] } : c));
}

export function queue(id: string, f: CardFields | null) {
  const p = loadPending();
  p[id] = f === null ? null : { ...(p[id] || {}), ...f };
  lsSet(KEYS.cardsPending, p);
}

let flushing: Promise<string> | null = null;

// Sends every queued change, three at a time. Returns the problem in words, or "".
export function flush(onLeft?: (n: number) => void): Promise<string> {
  if (flushing) return flushing;
  flushing = (async () => {
    let err = "";
    const p = loadPending();
    const ids = Object.keys(p);
    let next = 0;
    const worker = async () => {
      while (next < ids.length && !err) {
        const id = ids[next++];
        const sent = JSON.stringify(p[id]);
        try {
          if (p[id] === null) await getJson("/api/cards/" + id, { method: "DELETE" });
          else await postJson("/api/cards/" + id, p[id], "PATCH");
          // Done, unless it changed again while it was on its way.
          const now = loadPending();
          if (JSON.stringify(now[id]) === sent) { delete now[id]; lsSet(KEYS.cardsPending, now); }
          onLeft?.(Object.keys(now).length);
        } catch (e) {
          err = e instanceof UiError ? e.message : "Couldn't save to Notion.";
        }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    return err;
  })().finally(() => { flushing = null; });
  return flushing;
}

// Adds cards to Notion, 20 a request, and to this device's copy.
export async function addCards(list: CardFields[], onProgress?: (done: number) => void): Promise<{ made: FlashCard[]; err: string }> {
  const made: FlashCard[] = [];
  for (let i = 0; i < list.length; i += 20) {
    try {
      const j = await postJson("/api/cards", { cards: list.slice(i, i + 20) });
      made.push(...(j.cards as FlashCard[]));
      onProgress?.(made.length);
      if (j.error) return { made, err: j.error };
    } catch (e) {
      return { made, err: (e as Error).message || "Saving the cards failed." };
    }
  }
  return { made, err: "" };
}

// One card per cloze number, or a reversed copy: Anki's note types.
export type NoteType = "basic" | "reversed" | "cloze";
export function noteToCards(type: NoteType, front: string, back: string, deck: string, tags: string[]): CardFields[] {
  const base = { deck: cleanDeck(deck), tags };
  if (type === "cloze") {
    const ns = clozeNumbers(front);
    return (ns.length ? ns : [0]).map((n) => ({ ...base, front, back, cloze: n }));
  }
  const one = { ...base, front, back, cloze: 0 };
  return type === "reversed" && back.trim() ? [one, { ...base, front: back, back: front, cloze: 0 }] : [one];
}

// ---------- decks, limits and the answer log (this device) ----------

export interface DeckStore { extra: string[]; limits: Record<string, Limits>; folded: string[]; last: string }
export const loadDecks = () => ({ extra: [], limits: {}, folded: [], last: "Default", ...lsGet<Partial<DeckStore>>(KEYS.decks, {}) }) as DeckStore;
export const saveDecks = (d: DeckStore) => lsSet(KEYS.decks, d);

// A deck's limits, else its nearest parent's, else Anki's 20 new and 200 reviews.
export function limitsFor(d: DeckStore, deck: string): Limits {
  const parts = deck.split(SEP);
  for (let i = parts.length; i > 0; i--) {
    const l = d.limits[parts.slice(0, i).join(SEP)];
    if (l) return l;
  }
  return DEFAULT_LIMITS;
}

export interface LogEntry { t: number; id: string; deck: string; r: Rating; was: CardState; ms: number }
export const loadLog = () => lsGet<LogEntry[]>(KEYS.cardLog, []);
export const saveLog = (l: LogEntry[]) => lsSet(KEYS.cardLog, l.slice(-5000));
export const todayLog = (l: LogEntry[], now: number) => {
  const d = studyDay(now);
  return l.filter((e) => studyDay(e.t) === d);
};
export const reviewsToday = (l: LogEntry[], deck: string, now: number) => todayLog(l, now).filter((e) => e.was === "review" && inDeck(e.deck, deck)).length;

export function loadBuried(now: number): Set<string> {
  const b = lsGet<{ day: string; ids: string[] } | null>(KEYS.buried, null);
  return new Set(b && b.day === studyDay(now) ? b.ids : []);
}
export const saveBuried = (ids: Set<string>, now: number) => lsSet(KEYS.buried, { day: studyDay(now), ids: [...ids] });

// ---------- importing Anki's "Notes in Plain Text" and other lists ----------

const ENT: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'" };

// Anki keeps cards as HTML; Opti shows Markdown.
export function htmlToMd(s: string) {
  return s
    .replace(/\[sound:[^\]]*\]/g, "")
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/(div|p|li|h\d)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<(b|strong)>([\s\S]*?)<\/\1>/gi, (_m, _t, x) => (x.trim() ? `**${x}**` : x))
    .replace(/<(i|em)>([\s\S]*?)<\/\1>/gi, (_m, _t, x) => (x.trim() ? `*${x}*` : x))
    .replace(/<[^>]+>/g, "")
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === "#") return String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : +e.slice(1));
      return ENT[e.toLowerCase()] ?? m;
    })
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// Splits a delimited file, honouring "quoted fields" that hold the separator or line breaks.
function rows(text: string, sep: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let f = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { f += '"'; i++; }
      else if (ch === '"') q = false;
      else f += ch;
    } else if (ch === '"' && f === "") q = true;
    else if (ch === sep) { row.push(f); f = ""; }
    else if (ch === "\n") { row.push(f); out.push(row); row = []; f = ""; }
    else if (ch !== "\r") f += ch;
  }
  if (f || row.length) { row.push(f); out.push(row); }
  return out.filter((r) => r.some((x) => x.trim()));
}

const SEPS: Record<string, string> = { tab: "\t", comma: ",", semicolon: ";", pipe: "|", colon: ":", space: " " };

export interface Parsed { cards: CardFields[]; decks: string[]; skipped: number }

// Each line is front, back (and maybe more) split by tab, semicolon or comma.
// Anki's export headers (#separator, #html, #deck column, #tags column…) are read too.
export function parseImport(text: string, deck: string): Parsed {
  const head: Record<string, string> = {};
  const lines = text.replace(/^﻿/, "").split("\n");
  let i = 0;
  for (; i < lines.length && lines[i].startsWith("#"); i++) {
    const m = lines[i].match(/^#([a-z ]+):(.*)$/i);
    if (m) head[m[1].trim().toLowerCase()] = m[2].trim();
  }
  const body = lines.slice(i).join("\n");
  const sep = SEPS[(head.separator || "").toLowerCase()] || head.separator?.[0] || (body.includes("\t") ? "\t" : body.includes(";") ? ";" : ",");
  const html = head.html ? head.html === "true" : /<(br|div|b|i|span)\b/i.test(body);
  const col = (k: string) => (head[k] ? +head[k] - 1 : -1);
  const deckCol = col("deck column"), tagsCol = col("tags column"), typeCol = col("notetype column"), guidCol = col("guid column");
  const cards: CardFields[] = [];
  const decks = new Set<string>();
  let skipped = 0;
  for (const r of rows(body, sep)) {
    const fields = r.filter((_x, k) => k !== deckCol && k !== tagsCol && k !== typeCol && k !== guidCol).map((x) => (html ? htmlToMd(x) : x.trim()));
    const front = fields[0] || "";
    if (!front.trim()) { skipped++; continue; }
    const back = fields.slice(1).filter((x) => x.trim()).join("\n\n");
    const d = cleanDeck(deckCol >= 0 && r[deckCol]?.trim() ? r[deckCol] : deck);
    const tags = tagsCol >= 0 ? (r[tagsCol] || "").split(/\s+/).filter(Boolean) : [];
    const cloze = (typeCol >= 0 && /cloze/i.test(r[typeCol] || "")) || clozeNumbers(front).length > 0;
    decks.add(d);
    cards.push(...noteToCards(cloze ? "cloze" : "basic", front, back, d, tags));
  }
  return { cards, decks: [...decks], skipped };
}
