import "server-only";
import { cleanEmail } from "./auth";
import { mdToBlocks, type NBlock } from "./md2notion";
import { me, NotLoggedIn } from "./session";
import type { Feature, Mode, Subject, SubjectCode, SubjectKind } from "./subjects";
import type { CardFields, CardState, FlashCard } from "./srs";
import { DEV_KINDS, DEV_STATUSES, MAX_SHOTS, type DevFields, type DevItem, type DevKind, type DevShot, type DevStatus } from "./devlog";
import { EVENT_KINDS, type EventKind, type EventRow, type NoteKind, type NoteRow, type TaskRow, type TaskStatus, type TestRow } from "./types";

// Reads a Notion page through the official REST API and turns its blocks into
// Markdown, so the prompts see the same shape the artifact got from the MCP.

const API = "https://api.notion.com/v1";
const VERSION = "2022-06-28";
const MAX_DEPTH = 3;

export class NotionError extends Error {
  constructor(
    public code: "no_token" | "unauthorized" | "not_shared" | "rate_limited" | "upstream",
    message: string,
  ) {
    super(message);
  }
}

// The JSON error a route sends when a Notion call fails.
export function notionFail(e: unknown, what: string) {
  if (e instanceof NotLoggedIn) return Response.json({ code: "locked", error: e.message }, { status: 401 });
  if (e instanceof NotionError) return Response.json({ code: e.code, error: e.message }, { status: e.code === "no_token" ? 503 : 502 });
  console.error(`[notion] ${what} failed:`, e);
  return Response.json({ code: "upstream", error: `${what} failed. Try again.` }, { status: 502 });
}

interface RichText {
  type: string;
  plain_text: string;
  href?: string | null;
  equation?: { expression: string };
  annotations?: { bold?: boolean; italic?: boolean; code?: boolean; strikethrough?: boolean };
}

interface Block {
  id: string;
  type: string;
  has_children: boolean;
  [key: string]: unknown;
}

async function call(path: string, method = "GET", body?: unknown): Promise<Record<string, unknown>> {
  const token = process.env.NOTION_TOKEN;
  if (!token) throw new NotionError("no_token", "NOTION_TOKEN is not set in .env.local.");
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(API + path, {
      method,
      headers: { Authorization: `Bearer ${token}`, "Notion-Version": VERSION, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
    if (res.ok) return res.json();
    if (res.status === 429) {
      const wait = Number(res.headers.get("retry-after") || "1");
      await new Promise((r) => setTimeout(r, Math.min(wait, 5) * 1000));
      continue;
    }
    if (res.status === 401) throw new NotionError("unauthorized", "Notion rejected the token. Check NOTION_TOKEN.");
    if (res.status === 404 || res.status === 403)
      throw new NotionError("not_shared", "Notion can't see this page. Share OPTI with the integration (… menu, Connections).");
    if (res.status === 400) console.error("[notion] 400 on", method, path, await res.text().catch(() => ""));
    throw new NotionError("upstream", `Notion returned ${res.status}.`);
  }
  throw new NotionError("rate_limited", "Notion is rate limiting. Wait a moment and try again.");
}

async function children(id: string): Promise<Block[]> {
  const out: Block[] = [];
  let cursor: string | undefined;
  do {
    const q = "?page_size=100" + (cursor ? "&start_cursor=" + cursor : "");
    const r = await call(`/blocks/${id}/children${q}`);
    out.push(...((r.results as Block[]) || []));
    cursor = r.has_more ? (r.next_cursor as string) : undefined;
  } while (cursor);
  return out;
}

function rich(list: RichText[] | undefined): string {
  return (list || [])
    .map((t) => {
      if (t.type === "equation" && t.equation) return `$${t.equation.expression}$`;
      let s = t.plain_text;
      const a = t.annotations || {};
      if (a.code) s = "`" + s + "`";
      if (a.bold) s = `**${s}**`;
      if (a.italic) s = `*${s}*`;
      if (a.strikethrough) s = `~~${s}~~`;
      return s;
    })
    .join("");
}

async function render(blocks: Block[], depth: number, indent = ""): Promise<string[]> {
  const lines: string[] = [];
  let num = 0;
  let prevList = false;
  for (const b of blocks) {
    // Top-level blocks are split by a blank line, except items of one list, so a
    // table or formula after a list isn't read as part of its last item.
    const isList = /list_item|to_do|toggle/.test(b.type);
    if (depth === 0 && lines.length && !(isList && prevList)) lines.push("");
    prevList = isList;
    const v = (b[b.type] || {}) as { rich_text?: RichText[]; checked?: boolean; expression?: string; language?: string; title?: string; icon?: { emoji?: string } };
    const text = rich(v.rich_text);
    num = b.type === "numbered_list_item" ? num + 1 : 0;
    let line: string | null = null;
    let childIndent = indent;
    switch (b.type) {
      case "paragraph": line = indent + text; break;
      case "heading_1": line = "# " + text; break;
      case "heading_2": line = "## " + text; break;
      case "heading_3": line = "### " + text; break;
      case "bulleted_list_item": line = indent + "- " + text; childIndent = indent + "  "; break;
      case "numbered_list_item": line = indent + num + ". " + text; childIndent = indent + "   "; break;
      case "to_do": line = indent + (v.checked ? "- [x] " : "- [ ] ") + text; childIndent = indent + "  "; break;
      case "toggle": line = indent + "- " + text; childIndent = indent + "  "; break;
      case "quote": line = indent + "> " + text; break;
      case "callout": line = indent + "> " + (v.icon?.emoji ? v.icon.emoji + " " : "") + text; break;
      case "code": line = "```" + (v.language || "") + "\n" + text + "\n```"; break;
      case "equation": line = "$$" + (v.expression || "") + "$$"; break;
      case "divider": line = "---"; break;
      case "child_page": line = "## " + (v.title || ""); break;
      case "table": {
        const rows = await children(b.id);
        const cells = rows.map((r) => ((r.table_row as { cells: RichText[][] })?.cells || []).map((c) => rich(c).replace(/\|/g, "\\|")));
        if (cells.length) {
          lines.push("| " + cells[0].join(" | ") + " |", "|" + cells[0].map(() => "---").join("|") + "|");
          cells.slice(1).forEach((c) => lines.push("| " + c.join(" | ") + " |"));
        }
        continue;
      }
      default: continue; // images, files, embeds: the prompts ignore them anyway
    }
    lines.push(line);
    if (b.has_children && depth < MAX_DEPTH && b.type !== "child_page") {
      lines.push(...(await render(await children(b.id), depth + 1, childIndent)));
    }
  }
  return lines;
}

// A page as Markdown, plus how many photos it holds (the Markdown leaves them out).
export async function pageContent(pageId: string): Promise<{ md: string; images: number }> {
  await mine(pageId);
  const blocks = await children(pageId);
  const lines = await render(blocks, 0);
  return { md: lines.join("\n").replace(/\n{3,}/g, "\n\n").trim(), images: blocks.filter((b) => b.type === "image").length };
}

// ---------- Homework and Notebook databases in OPTI ----------

export const HOMEWORK_DB = "3f4af48986db8133b920ff3e440ea0d6";
export const NOTEBOOK_DB = "3f4af48986db8192bfd4fe7d9a7b584f";

type Prop = { type: string; [k: string]: unknown };
interface PageObj { id: string; url: string; created_time: string; properties: Record<string, Prop> }

const txt = (p?: Prop) => {
  const list = p ? (p[p.type] as RichText[] | undefined) : undefined;
  return Array.isArray(list) ? list.map((r) => r.plain_text).join("") : "";
};
const sel = (p?: Prop) => (p?.select as { name?: string } | null | undefined)?.name || "";
const plainRt = (s: string) => [{ type: "text", text: { content: s.slice(0, 1900) } }];
// Long text split over several pieces: Notion takes at most 2000 characters in one.
const longRt = (s: string) => {
  const out = [];
  for (let i = 0; i < Math.min(s.length, 38000); i += 1900) out.push({ type: "text", text: { content: s.slice(i, i + 1900) } });
  return out;
};

// ---------- Accounts: every row belongs to one email ----------
// All accounts share the same Notion databases. Each row has an Owner column with the
// email that made it, and Opti only ever reads or changes the rows of whoever is logged
// in. Rows from before accounts (Owner empty) belong to the owner (OPTI_OWNER_EMAIL).

const OWNER = "Owner";
const ownerReady = new Set<string>();

// Each database gets its Owner column once; adding it again does nothing.
async function withOwner(db: string) {
  if (!ownerReady.has(db)) {
    await call(`/databases/${db}`, "PATCH", { properties: { [OWNER]: { rich_text: {} } } });
    ownerReady.add(db);
  }
  return db;
}

async function ownerFilter() {
  const u = await me();
  const own = { property: OWNER, rich_text: { equals: u.email } };
  return u.owner ? { or: [own, { property: OWNER, rich_text: { is_empty: true } }] } : own;
}

// A new row in a database, marked as the logged-in account's.
async function newPage(db: string, properties: Record<string, unknown>): Promise<PageObj> {
  const u = await me();
  await withOwner(db);
  return (await call("/pages", "POST", { parent: { database_id: db }, properties: { ...properties, [OWNER]: { rich_text: plainRt(u.email) } } })) as unknown as PageObj;
}

const bare = (id: string) => id.replace(/-/g, "").toLowerCase();

// Reads a page and makes sure it's the logged-in account's, before Opti shows or changes it.
async function mine(id: string): Promise<PageObj> {
  const u = await me();
  const p = (await call(`/pages/${id}`)) as unknown as PageObj & { parent?: { database_id?: string } };
  const users = await findUsersDb();
  const inUsers = !!users && !!p.parent?.database_id && bare(p.parent.database_id) === bare(users);
  const owner = cleanEmail(txt(p.properties?.[OWNER]));
  if (!inUsers && (owner === u.email || (u.owner && !owner))) return p;
  throw new NotionError("not_shared", "Opti can't find that in your account.");
}

async function queryAll(db: string, body: Record<string, unknown>): Promise<PageObj[]> {
  await withOwner(db);
  const own = await ownerFilter();
  const filter = body.filter ? { and: [own, body.filter] } : own;
  return queryRaw(db, { ...body, filter });
}

// Every row a query finds, page by page, without the Owner check (only for the Users database).
async function queryRaw(db: string, body: Record<string, unknown>): Promise<PageObj[]> {
  const out: PageObj[] = [];
  let cursor: string | undefined;
  do {
    const r = await call(`/databases/${db}/query`, "POST", { ...body, page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) });
    out.push(...((r.results as PageObj[]) || []));
    cursor = r.has_more ? (r.next_cursor as string) : undefined;
  } while (cursor);
  return out;
}

const EXTRA = "Extra practice";

const toTask = (p: PageObj): TaskRow => ({
  id: p.id,
  url: p.url,
  subject: sel(p.properties.Subject) as SubjectCode,
  title: txt(p.properties.Task),
  page: (p.properties.Page?.number as number | null | undefined) ?? null,
  exercise: txt(p.properties.Exercise),
  status: (sel(p.properties.Status) || "To do") as TaskStatus,
  // Stored the other way round, as "Extra practice", so rows from before (and rows typed
  // into Notion by hand) stay homework.
  assigned: p.properties[EXTRA]?.checkbox !== true,
  added: Date.parse(p.created_time),
});

let extraReady = false;

// The Homework database gets its "Extra practice" column once; adding it again does nothing.
async function homeworkReady() {
  if (extraReady) return;
  await call(`/databases/${HOMEWORK_DB}`, "PATCH", { properties: { [EXTRA]: { checkbox: {} } } });
  extraReady = true;
}

// Oldest first, so the last task of a subject is the newest homework.
export async function listTasks(): Promise<TaskRow[]> {
  const rows = await queryAll(HOMEWORK_DB, { sorts: [{ timestamp: "created_time", direction: "ascending" }] });
  return rows.map(toTask).filter((t) => t.subject && t.title);
}

// Notion takes two levels of nesting per request; deeper children are lifted up a level.
function clamp(blocks: NBlock[], depth = 0): NBlock[] {
  return blocks.flatMap((b) => {
    const v = b[b.type] as { children?: NBlock[] } | undefined;
    if (!v?.children || b.type === "table") return [b];
    if (depth >= 1) {
      const kids = v.children;
      delete v.children;
      return [b, ...clamp(kids, depth)];
    }
    v.children = clamp(v.children, depth + 1);
    return [b];
  });
}

async function appendBlocks(pageId: string, blocks: NBlock[]) {
  const list = clamp(blocks);
  for (let i = 0; i < list.length; i += 100) await call(`/blocks/${pageId}/children`, "PATCH", { children: list.slice(i, i + 100) });
}

export async function createTask(t: { subject: SubjectCode; title: string; page: number | null; exercise: string; md: string; assigned: boolean; imageUpload?: string | null }): Promise<TaskRow> {
  await homeworkReady();
  const p = await newPage(HOMEWORK_DB, {
    Task: { title: plainRt(t.title) },
    Subject: { select: { name: t.subject } },
    Page: { number: t.page },
    Exercise: { rich_text: plainRt(t.exercise) },
    Status: { select: { name: "To do" } },
    [EXTRA]: { checkbox: !t.assigned },
  });
  const blocks = mdToBlocks(t.md);
  if (t.imageUpload) blocks.push({ type: "image", image: { type: "file_upload", file_upload: { id: t.imageUpload } } });
  await appendBlocks(p.id, blocks);
  return toTask(p);
}

export async function setTaskStatus(id: string, status: TaskStatus) {
  await mine(id);
  await call(`/pages/${id}`, "PATCH", {
    properties: {
      Status: { select: { name: status } },
      "Done on": { date: status === "Done" ? { start: new Date().toISOString().slice(0, 10) } : null },
    },
  });
}

// Moves a task between homework and extra practice.
export async function setTaskAssigned(id: string, assigned: boolean) {
  await mine(id);
  await homeworkReady();
  await call(`/pages/${id}`, "PATCH", { properties: { [EXTRA]: { checkbox: !assigned } } });
}

// The photos on a page, downloaded so Claude can look at them.
export async function pageImages(id: string, max = 4): Promise<{ data: string; mediaType: string }[]> {
  await mine(id);
  const imgs = (await children(id)).filter((b) => b.type === "image").slice(0, max);
  const out: { data: string; mediaType: string }[] = [];
  for (const b of imgs) {
    const v = b.image as { file?: { url: string }; external?: { url: string } };
    const url = v.file?.url || v.external?.url;
    if (!url) continue;
    const r = await fetch(url, { cache: "no-store" }).catch(() => null);
    if (!r?.ok) continue;
    const type = (r.headers.get("content-type") || "").split(";")[0];
    if (!/^image\/(jpeg|png|gif|webp)$/.test(type)) continue;
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 3.7 * 1024 * 1024) continue; // stays under Claude's 5 MB once base64-encoded
    out.push({ data: buf.toString("base64"), mediaType: type });
  }
  return out;
}

export async function uploadImage(data: Buffer, mediaType: string, name: string): Promise<string> {
  const up = await call("/file_uploads", "POST", { filename: name, content_type: mediaType });
  const fd = new FormData();
  fd.append("file", new Blob([new Uint8Array(data)], { type: mediaType }), name);
  const res = await fetch(`${API}/file_uploads/${up.id}/send`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.NOTION_TOKEN}`, "Notion-Version": VERSION },
    body: fd,
  });
  if (!res.ok) throw new NotionError("upstream", `Uploading the photo to Notion failed (${res.status}).`);
  return up.id as string;
}

// Notion adds a select option the first time a page uses it, so new kinds need no setup.
const KIND_NAME: Record<NoteKind, string> = { formulas: "Formulas", conspect: "Conspect", cards: "Flashcards", solution: "Solution", review: "Test review", mock: "Mock test", theory: "Theory" };
const KIND_OF: Record<string, NoteKind> = Object.fromEntries(Object.entries(KIND_NAME).map(([k, v]) => [v, k as NoteKind]));

export async function listNotes(): Promise<NoteRow[]> {
  const rows = await queryAll(NOTEBOOK_DB, { sorts: [{ timestamp: "created_time", direction: "descending" }] });
  return rows
    .map((p) => ({
      id: p.id,
      url: p.url,
      subject: sel(p.properties.Subject) as SubjectCode,
      kind: KIND_OF[sel(p.properties.Kind)] || ("conspect" as NoteKind),
      title: txt(p.properties.Title),
      taskId: ((p.properties.Task?.relation as { id: string }[] | undefined) || [])[0]?.id || null,
      created: Date.parse(p.created_time),
    }))
    .filter((n) => n.subject && n.title);
}

function inlineOf(s: string) {
  const b = mdToBlocks(s)[0];
  return (b?.[b.type] as { rich_text?: unknown[] } | undefined)?.rich_text || plainRt(s);
}

export async function createNote(n: { subject: SubjectCode; kind: NoteKind; title: string; taskId?: string | null; md?: string; cards?: { q: string; a: string }[] }): Promise<NoteRow> {
  if (n.taskId) await mine(n.taskId);
  const p = await newPage(NOTEBOOK_DB, {
    Title: { title: plainRt(n.title) },
    Subject: { select: { name: n.subject } },
    Kind: { select: { name: KIND_NAME[n.kind] } },
    ...(n.taskId ? { Task: { relation: [{ id: n.taskId }] } } : {}),
  });
  // Flashcards become toggles: the question opens to show the answer.
  const blocks: NBlock[] = n.cards
    ? n.cards.map((c) => ({ type: "toggle", toggle: { rich_text: inlineOf(c.q), children: mdToBlocks(c.a) } }))
    : mdToBlocks(n.md || "");
  await appendBlocks(p.id, blocks);
  return { id: p.id, url: p.url, subject: n.subject, kind: n.kind, title: n.title, taskId: n.taskId || null, created: Date.parse(p.created_time) };
}

export async function renameNote(id: string, title: string) {
  await mine(id);
  await call(`/pages/${id}`, "PATCH", { properties: { Title: { title: plainRt(title) } } });
}

// Moves a page to Notion's trash, where it can still be restored.
export async function trashPage(id: string) {
  await mine(id);
  await call(`/pages/${id}`, "PATCH", { archived: true });
}

// ---------- Subjects database (the student's own subjects) ----------

const KIND_LABEL: Record<string, string> = { calc: "Maths-style", phys: "Science with units", general: "Theory and facts", lang: "Foreign language" };
const KIND_KEY: Record<string, SubjectKind> = { "Maths-style": "calc", "Science with units": "phys", "Theory and facts": "general", "Foreign language": "lang" };
const FEATURE_LABEL: Record<Feature, string> = { solve: "Solve", conspect: "Conspect", cards: "Flashcards" };
const FEATURE_KEY: Record<string, Feature> = { Solve: "solve", Conspect: "conspect", Flashcards: "cards" };

const MODE_LABEL: Record<Mode, string> = { school: "School", explore: "Explore" };

let optiPage: string | null = null;
let modeReady = false; // the Subjects database has its Mode column
let subjectsDb: string | null | undefined; // undefined: not looked for yet; null: not made yet

// The OPTI page: the parent of the Homework database.
async function optiPageId() {
  if (optiPage) return optiPage;
  const db = await call(`/databases/${HOMEWORK_DB}`);
  const parent = db.parent as { type: string; page_id?: string };
  if (parent?.type !== "page_id" || !parent.page_id) throw new NotionError("upstream", "Couldn't find the OPTI page in Notion.");
  return (optiPage = parent.page_id);
}

async function findSubjectsDb(): Promise<string | null> {
  if (subjectsDb !== undefined) return subjectsDb;
  const kids = await children(await optiPageId());
  const hit = kids.find((b) => b.type === "child_database" && (b.child_database as { title?: string })?.title === "Subjects");
  return (subjectsDb = hit ? hit.id : null);
}

async function makeSubjectsDb(): Promise<string> {
  const found = await findSubjectsDb();
  if (found) return found;
  const db = await call("/databases", "POST", {
    parent: { type: "page_id", page_id: await optiPageId() },
    title: [{ type: "text", text: { content: "Subjects" } }],
    is_inline: true,
    properties: {
      Name: { title: {} },
      Code: { rich_text: {} },
      Type: { select: { options: Object.values(KIND_LABEL).map((name) => ({ name })) } },
      Language: { select: { options: [{ name: "Lithuanian" }, { name: "English" }] } },
      Features: { multi_select: { options: Object.values(FEATURE_LABEL).map((name) => ({ name })) } },
      Colour: { rich_text: {} },
      Timetable: { rich_text: {} },
      Instructions: { rich_text: {} },
      Mode: { select: { options: Object.values(MODE_LABEL).map((name) => ({ name })) } },
    },
  });
  modeReady = true;
  return (subjectsDb = db.id as string);
}

// Subjects databases made before Opti had modes get their Mode column once.
async function subjectsDbWithMode(): Promise<string> {
  const db = await makeSubjectsDb();
  if (!modeReady) {
    await call(`/databases/${db}`, "PATCH", { properties: { Mode: { select: { options: Object.values(MODE_LABEL).map((name) => ({ name })) } } } });
    modeReady = true;
  }
  return db;
}

const toSubject = (p: PageObj): Subject => ({
  id: p.id,
  code: txt(p.properties.Code).trim().toUpperCase(),
  name: txt(p.properties.Name).trim(),
  kind: KIND_KEY[sel(p.properties.Type)] || "general",
  lang: sel(p.properties.Language) === "English" ? "en" : "lt",
  features: ((p.properties.Features?.multi_select as { name: string }[] | undefined) || []).map((o) => FEATURE_KEY[o.name]).filter(Boolean),
  color: /^#[0-9a-f]{6}$/i.test(txt(p.properties.Colour).trim()) ? txt(p.properties.Colour).trim() : "#9aa3ad",
  tt: txt(p.properties.Timetable).trim(),
  notes: txt(p.properties.Instructions).trim(),
  mode: sel(p.properties.Mode) === MODE_LABEL.explore ? "explore" : "school",
});

// The student's own subjects, oldest first. None yet when the database isn't there.
export async function listCustomSubjects(): Promise<Subject[]> {
  const db = await findSubjectsDb();
  if (!db) return [];
  const rows = await queryAll(db, { sorts: [{ timestamp: "created_time", direction: "ascending" }] });
  return rows.map(toSubject).filter((s) => s.code && s.name);
}

const subjectProps = (s: Omit<Subject, "id">) => ({
  Name: { title: plainRt(s.name) },
  Code: { rich_text: plainRt(s.code) },
  Type: { select: { name: KIND_LABEL[s.kind] || KIND_LABEL.general } },
  Language: { select: { name: s.lang === "en" ? "English" : "Lithuanian" } },
  Features: { multi_select: s.features.map((f) => ({ name: FEATURE_LABEL[f] })) },
  Colour: { rich_text: plainRt(s.color) },
  Timetable: { rich_text: plainRt(s.tt) },
  Instructions: { rich_text: plainRt(s.notes) },
  Mode: { select: { name: MODE_LABEL[s.mode || "school"] } },
});

export async function createSubject(s: Omit<Subject, "id">): Promise<Subject> {
  const p = await newPage(await subjectsDbWithMode(), subjectProps(s));
  return toSubject(p);
}

export async function updateSubject(id: string, s: Omit<Subject, "id">): Promise<Subject> {
  await mine(id);
  await subjectsDbWithMode();
  const p = (await call(`/pages/${id}`, "PATCH", { properties: subjectProps(s) })) as unknown as PageObj;
  return toSubject(p);
}

// ---------- Tests database (atsiskaitymai) ----------
// A test links to the Homework rows it covers and to the Notebook rows made for it,
// so everything done in Opti can be gathered again before the test.

const TEST_STATUS = ["Upcoming", "Done"] as const;
let testsDb: string | null | undefined; // undefined: not looked for yet; null: not made yet

async function findTestsDb(): Promise<string | null> {
  if (testsDb !== undefined) return testsDb;
  const kids = await children(await optiPageId());
  const hit = kids.find((b) => b.type === "child_database" && (b.child_database as { title?: string })?.title === "Tests");
  return (testsDb = hit ? hit.id : null);
}

async function makeTestsDb(): Promise<string> {
  const found = await findTestsDb();
  if (found) return found;
  const db = await call("/databases", "POST", {
    parent: { type: "page_id", page_id: await optiPageId() },
    title: [{ type: "text", text: { content: "Tests" } }],
    is_inline: true,
    properties: {
      Name: { title: {} },
      Subject: { select: { options: [] } },
      Date: { date: {} },
      Status: { select: { options: TEST_STATUS.map((name) => ({ name })) } },
      Grade: { rich_text: {} },
      Topics: { rich_text: {} },
      Tasks: { relation: { database_id: HOMEWORK_DB, type: "single_property", single_property: {} } },
      Notes: { relation: { database_id: NOTEBOOK_DB, type: "single_property", single_property: {} } },
    },
  });
  return (testsDb = db.id as string);
}

// A page lists at most 25 links of a relation; the rest are read page by page.
async function relIds(p: PageObj, name: string): Promise<string[]> {
  const prop = p.properties[name] as (Prop & { id?: string; has_more?: boolean }) | undefined;
  const first = ((prop?.relation as { id: string }[] | undefined) || []).map((r) => r.id);
  if (!prop?.has_more || !prop.id) return first;
  const out: string[] = [];
  let cursor: string | undefined;
  do {
    const r = await call(`/pages/${p.id}/properties/${encodeURIComponent(prop.id)}?page_size=100` + (cursor ? "&start_cursor=" + cursor : ""));
    out.push(...((r.results as { relation?: { id: string } }[]) || []).flatMap((x) => (x.relation ? [x.relation.id] : [])));
    cursor = r.has_more ? (r.next_cursor as string) : undefined;
  } while (cursor);
  return out;
}

const TOPIC_SEP = " | ";

async function toTest(p: PageObj): Promise<TestRow> {
  const [taskIds, noteIds] = await Promise.all([relIds(p, "Tasks"), relIds(p, "Notes")]);
  return {
    id: p.id,
    url: p.url,
    subject: sel(p.properties.Subject) as SubjectCode,
    name: txt(p.properties.Name).trim(),
    date: (p.properties.Date?.date as { start?: string } | null | undefined)?.start?.slice(0, 10) || null,
    status: sel(p.properties.Status) === "Done" ? "Done" : "Upcoming",
    grade: txt(p.properties.Grade).trim(),
    topics: txt(p.properties.Topics).split(TOPIC_SEP).map((x) => x.trim()).filter(Boolean),
    taskIds,
    noteIds,
    created: Date.parse(p.created_time),
  };
}

// Soonest first; tests without a date last. None yet when the database isn't there.
export async function listTests(): Promise<TestRow[]> {
  const db = await findTestsDb();
  if (!db) return [];
  const rows = await queryAll(db, { sorts: [{ property: "Date", direction: "ascending" }] });
  const out: TestRow[] = [];
  for (let i = 0; i < rows.length; i += 3) out.push(...(await Promise.all(rows.slice(i, i + 3).map(toTest))));
  return out.filter((t) => t.subject && t.name);
}

export type TestFields = Partial<Pick<TestRow, "subject" | "name" | "date" | "status" | "grade" | "topics" | "taskIds" | "noteIds">>;

const testProps = (t: TestFields) => ({
  ...(t.name !== undefined ? { Name: { title: plainRt(t.name) } } : {}),
  ...(t.subject !== undefined ? { Subject: { select: { name: t.subject } } } : {}),
  ...(t.date !== undefined ? { Date: { date: t.date ? { start: t.date } : null } } : {}),
  ...(t.status !== undefined ? { Status: { select: { name: t.status } } } : {}),
  ...(t.grade !== undefined ? { Grade: { rich_text: plainRt(t.grade) } } : {}),
  ...(t.topics !== undefined ? { Topics: { rich_text: plainRt(t.topics.join(TOPIC_SEP)) } } : {}),
  ...(t.taskIds !== undefined ? { Tasks: { relation: t.taskIds.map((id) => ({ id })) } } : {}),
  ...(t.noteIds !== undefined ? { Notes: { relation: t.noteIds.map((id) => ({ id })) } } : {}),
});

// A test may only link to the account's own homework and notes.
async function ownLinks(t: TestFields) {
  for (const id of [...(t.taskIds || []), ...(t.noteIds || [])]) await mine(id);
}

export async function createTest(t: TestFields & { subject: SubjectCode; name: string }): Promise<TestRow> {
  await ownLinks(t);
  const p = await newPage(await makeTestsDb(), testProps({ status: "Upcoming", ...t }));
  return toTest(p);
}

export async function updateTest(id: string, t: TestFields): Promise<TestRow> {
  await mine(id);
  await ownLinks(t);
  const p = (await call(`/pages/${id}`, "PATCH", { properties: testProps(t) })) as unknown as PageObj;
  return toTest(p);
}

// A test's photos (the teacher's topic list, textbook pages, class notes) sit on its page,
// so a later review can send them to Claude again (photoContent's pagePhotos).
export interface TestPhoto {
  id: string; // the image block
  url: string; // Notion's link to the file; it expires after about an hour
}

export async function testPhotos(id: string): Promise<TestPhoto[]> {
  await mine(id);
  return (await children(id))
    .filter((b) => b.type === "image")
    .map((b) => {
      const v = b.image as { file?: { url: string }; external?: { url: string } };
      return { id: b.id, url: v.file?.url || v.external?.url || "" };
    })
    .filter((x) => x.url);
}

export async function addTestPhoto(id: string, data: Buffer, mediaType: string, name: string): Promise<TestPhoto[]> {
  await mine(id);
  const upload = await uploadImage(data, mediaType, name);
  await call(`/blocks/${id}/children`, "PATCH", { children: [{ type: "image", image: { type: "file_upload", file_upload: { id: upload } } }] });
  return testPhotos(id);
}

// Only an image block on that test's page is removed.
export async function removeTestPhoto(id: string, block: string): Promise<TestPhoto[] | null> {
  const have = await testPhotos(id);
  if (!have.some((x) => x.id === block)) return null;
  await call(`/blocks/${block}`, "DELETE");
  return have.filter((x) => x.id !== block);
}

// ---------- Events database (the Calendar tab) ----------
// School events, trips, deadlines and days off. Tests stay in the Tests database.

let eventsDb: string | null | undefined; // undefined: not looked for yet; null: not made yet

async function findEventsDb(): Promise<string | null> {
  if (eventsDb !== undefined) return eventsDb;
  const kids = await children(await optiPageId());
  const hit = kids.find((b) => b.type === "child_database" && (b.child_database as { title?: string })?.title === "Events");
  return (eventsDb = hit ? hit.id : null);
}

async function makeEventsDb(): Promise<string> {
  const found = await findEventsDb();
  if (found) return found;
  const db = await call("/databases", "POST", {
    parent: { type: "page_id", page_id: await optiPageId() },
    title: [{ type: "text", text: { content: "Events" } }],
    is_inline: true,
    properties: {
      Name: { title: {} },
      Kind: { select: { options: EVENT_KINDS.map((name) => ({ name })) } },
      Date: { date: {} },
      Subject: { select: { options: [] } },
      Note: { rich_text: {} },
    },
  });
  return (eventsDb = db.id as string);
}

const toEvent = (p: PageObj): EventRow => {
  const d = p.properties.Date?.date as { start?: string; end?: string | null } | null | undefined;
  const kind = sel(p.properties.Kind) as EventKind;
  return {
    id: p.id,
    url: p.url,
    name: txt(p.properties.Name).trim(),
    kind: EVENT_KINDS.includes(kind) ? kind : "Event",
    date: d?.start?.slice(0, 10) || "",
    end: d?.end?.slice(0, 10) || null,
    subject: sel(p.properties.Subject) as SubjectCode,
    note: txt(p.properties.Note).trim(),
    created: Date.parse(p.created_time),
  };
};

// Soonest first. None yet when the database isn't there.
export async function listEvents(): Promise<EventRow[]> {
  const db = await findEventsDb();
  if (!db) return [];
  const rows = await queryAll(db, { sorts: [{ property: "Date", direction: "ascending" }] });
  return rows.map(toEvent).filter((e) => e.name && e.date);
}

export type EventFields = Partial<Pick<EventRow, "name" | "kind" | "date" | "end" | "subject" | "note">>;

// Notion keeps start and end in one property, so both are sent whenever either changes.
const eventProps = (e: EventFields) => ({
  ...(e.name !== undefined ? { Name: { title: plainRt(e.name) } } : {}),
  ...(e.kind !== undefined ? { Kind: { select: { name: e.kind } } } : {}),
  ...(e.date !== undefined ? { Date: { date: { start: e.date, end: e.end && e.end > e.date ? e.end : null } } } : {}),
  ...(e.subject !== undefined ? { Subject: { select: e.subject ? { name: e.subject } : null } } : {}),
  ...(e.note !== undefined ? { Note: { rich_text: plainRt(e.note) } } : {}),
});

export async function createEvent(e: EventFields & { name: string; date: string }): Promise<EventRow> {
  const p = await newPage(await makeEventsDb(), eventProps({ kind: "Event", ...e }));
  return toEvent(p);
}

export async function updateEvent(id: string, e: EventFields): Promise<EventRow> {
  await mine(id);
  const p = (await call(`/pages/${id}`, "PATCH", { properties: eventProps(e) })) as unknown as PageObj;
  return toEvent(p);
}

// ---------- Flashcards database (Anki-style decks) ----------
// One row per card: the text, its deck and its spaced-repetition schedule, so every
// device studies the same cards.

const CARD_STATE: Record<CardState, string> = { new: "New", learning: "Learning", review: "Review", relearning: "Relearning" };
const CARD_STATE_OF: Record<string, CardState> = Object.fromEntries(Object.entries(CARD_STATE).map(([k, v]) => [v, k as CardState]));
let cardsDb: string | null | undefined; // undefined: not looked for yet; null: not made yet
let answerReady = false; // the database has its Answer column

async function findCardsDb(): Promise<string | null> {
  if (cardsDb !== undefined) return cardsDb;
  const kids = await children(await optiPageId());
  const hit = kids.find((b) => b.type === "child_database" && (b.child_database as { title?: string })?.title === "Flashcards");
  return (cardsDb = hit ? hit.id : null);
}

async function makeCardsDb(): Promise<string> {
  const found = await findCardsDb();
  if (found) return found;
  const db = await call("/databases", "POST", {
    parent: { type: "page_id", page_id: await optiPageId() },
    title: [{ type: "text", text: { content: "Flashcards" } }],
    is_inline: true,
    properties: {
      Front: { title: {} },
      Back: { rich_text: {} },
      Deck: { rich_text: {} },
      Tags: { rich_text: {} },
      Cloze: { number: {} },
      Answer: { rich_text: {} },
      State: { select: { options: Object.values(CARD_STATE).map((name) => ({ name })) } },
      Due: { date: {} },
      Interval: { number: {} },
      Ease: { number: {} },
      Step: { number: {} },
      Reps: { number: {} },
      Lapses: { number: {} },
      Suspended: { checkbox: {} },
      Introduced: { date: {} },
      "Last review": { date: {} },
    },
  });
  answerReady = true;
  return (cardsDb = db.id as string);
}

// Flashcards databases made before synonym cards get their Answer column once.
async function cardsDbReady(): Promise<string> {
  const db = await makeCardsDb();
  if (!answerReady) {
    await call(`/databases/${db}`, "PATCH", { properties: { Answer: { rich_text: {} } } });
    answerReady = true;
  }
  return db;
}

const num = (p?: Prop) => (typeof p?.number === "number" ? (p.number as number) : 0);
const dateMs = (p?: Prop) => {
  const s = (p?.date as { start?: string } | null | undefined)?.start;
  return s ? Date.parse(s) : 0;
};

const toCard = (p: PageObj): FlashCard => ({
  id: p.id,
  url: p.url,
  deck: txt(p.properties.Deck).trim() || "Default",
  front: txt(p.properties.Front),
  back: txt(p.properties.Back),
  tags: txt(p.properties.Tags).split(/\s+/).filter(Boolean),
  cloze: num(p.properties.Cloze),
  answer: txt(p.properties.Answer).trim(),
  state: CARD_STATE_OF[sel(p.properties.State)] || "new",
  due: dateMs(p.properties.Due),
  ivl: num(p.properties.Interval),
  ease: num(p.properties.Ease) || 2.5,
  step: num(p.properties.Step),
  reps: num(p.properties.Reps),
  lapses: num(p.properties.Lapses),
  suspended: !!p.properties.Suspended?.checkbox,
  introduced: (p.properties.Introduced?.date as { start?: string } | null | undefined)?.start?.slice(0, 10) || null,
  last: dateMs(p.properties["Last review"]) || null,
  created: Date.parse(p.created_time),
});

const cardProps = (c: CardFields) => ({
  ...(c.front !== undefined ? { Front: { title: longRt(c.front) } } : {}),
  ...(c.back !== undefined ? { Back: { rich_text: longRt(c.back) } } : {}),
  ...(c.deck !== undefined ? { Deck: { rich_text: plainRt(c.deck) } } : {}),
  ...(c.tags !== undefined ? { Tags: { rich_text: plainRt(c.tags.join(" ")) } } : {}),
  ...(c.cloze !== undefined ? { Cloze: { number: c.cloze || null } } : {}),
  ...(c.answer !== undefined ? { Answer: { rich_text: plainRt(c.answer) } } : {}),
  ...(c.state !== undefined ? { State: { select: { name: CARD_STATE[c.state] } } } : {}),
  ...(c.due !== undefined ? { Due: { date: c.due ? { start: new Date(c.due).toISOString() } : null } } : {}),
  ...(c.ivl !== undefined ? { Interval: { number: c.ivl } } : {}),
  ...(c.ease !== undefined ? { Ease: { number: Math.round(c.ease * 1000) / 1000 } } : {}),
  ...(c.step !== undefined ? { Step: { number: c.step } } : {}),
  ...(c.reps !== undefined ? { Reps: { number: c.reps } } : {}),
  ...(c.lapses !== undefined ? { Lapses: { number: c.lapses } } : {}),
  ...(c.suspended !== undefined ? { Suspended: { checkbox: c.suspended } } : {}),
  ...(c.introduced !== undefined ? { Introduced: { date: c.introduced ? { start: c.introduced } : null } } : {}),
  ...(c.last !== undefined ? { "Last review": { date: c.last ? { start: new Date(c.last).toISOString() } : null } } : {}),
});

// Oldest first, the order new cards are shown in. None yet when the database isn't there.
export async function listCards(): Promise<FlashCard[]> {
  const db = await findCardsDb();
  if (!db) return [];
  const rows = await queryAll(db, { sorts: [{ timestamp: "created_time", direction: "ascending" }] });
  return rows.map(toCard).filter((c) => c.front.trim());
}

export async function createCard(c: CardFields & { front: string; deck: string }): Promise<FlashCard> {
  const p = await newPage(await cardsDbReady(), cardProps({ state: "new", ease: 2.5, ...c }));
  return toCard(p);
}

export async function updateCard(id: string, c: CardFields) {
  await mine(id);
  if (c.answer !== undefined) await cardsDbReady();
  await call(`/pages/${id}`, "PATCH", { properties: cardProps(c) });
}

// ---------- Dev log database (Opti's own to-do list) ----------
// Future features, ideas and fixes for Opti itself. Made in OPTI the first time.

let devDb: string | null | undefined; // undefined: not looked for yet; null: not made yet

async function findDevDb(): Promise<string | null> {
  if (devDb !== undefined) return devDb;
  const kids = await children(await optiPageId());
  const hit = kids.find((b) => b.type === "child_database" && (b.child_database as { title?: string })?.title === "Dev log");
  return (devDb = hit ? hit.id : null);
}

async function makeDevDb(): Promise<string> {
  const found = await findDevDb();
  if (found) return found;
  const db = await call("/databases", "POST", {
    parent: { type: "page_id", page_id: await optiPageId() },
    title: [{ type: "text", text: { content: "Dev log" } }],
    is_inline: true,
    properties: {
      Title: { title: {} },
      Type: { select: { options: DEV_KINDS.map((name) => ({ name })) } },
      Status: { select: { options: DEV_STATUSES.map((name) => ({ name })) } },
      Note: { rich_text: {} },
      "Done on": { date: {} },
      Shots: { files: {} },
    },
  });
  shotsReady = true;
  return (devDb = db.id as string);
}

// Dev log databases made before screenshots get their Shots column once.
let shotsReady = false;
async function devDbWithShots(): Promise<string> {
  const db = await makeDevDb();
  if (!shotsReady) {
    await call(`/databases/${db}`, "PATCH", { properties: { Shots: { files: {} } } });
    shotsReady = true;
  }
  return db;
}

type FileVal = { name: string; type: string; file?: { url: string }; external?: { url: string } };
const devFiles = (p: PageObj) => ((p.properties.Shots?.files as FileVal[] | undefined) || []).filter((f) => f.file?.url || f.external?.url);

const toDev = (p: PageObj): DevItem => {
  const kind = sel(p.properties.Type) as DevKind;
  const status = sel(p.properties.Status) as DevStatus;
  return {
    id: p.id,
    url: p.url,
    title: txt(p.properties.Title).trim(),
    kind: DEV_KINDS.includes(kind) ? kind : "Feature",
    status: DEV_STATUSES.includes(status) ? status : "To do",
    note: txt(p.properties.Note).trim(),
    done: (p.properties["Done on"]?.date as { start?: string } | null | undefined)?.start?.slice(0, 10) || null,
    shots: devFiles(p).map((f): DevShot => ({ name: f.name, url: (f.file?.url || f.external?.url) as string })),
    created: Date.parse(p.created_time),
  };
};

// Files already on the page, passed back as they are so Notion keeps them.
const keepFiles = (list: FileVal[]) => list.map((f) => (f.file ? { name: f.name, type: "file", file: { url: f.file.url } } : { name: f.name, type: "external", external: { url: f.external!.url } }));

// Adds one screenshot to an entry: uploaded to Notion, then put in its Shots column.
export async function addDevShot(id: string, data: Buffer, mediaType: string, name: string): Promise<DevItem> {
  await devDbWithShots();
  const page = await mine(id);
  const have = devFiles(page);
  if (have.length >= MAX_SHOTS) throw new NotionError("upstream", `An entry holds at most ${MAX_SHOTS} screenshots.`);
  const upload = await uploadImage(data, mediaType, name);
  const files = [...keepFiles(have), { name, type: "file_upload", file_upload: { id: upload } }];
  const p = (await call(`/pages/${id}`, "PATCH", { properties: { Shots: { files } } })) as unknown as PageObj;
  return toDev(p);
}

// Takes one screenshot off an entry. null when the list changed meanwhile (name no longer at that place).
export async function removeDevShot(id: string, index: number, name: string): Promise<DevItem | null> {
  const page = await mine(id);
  const have = devFiles(page);
  if (have[index]?.name !== name) return null;
  const files = keepFiles(have.filter((_, i) => i !== index));
  const p = (await call(`/pages/${id}`, "PATCH", { properties: { Shots: { files } } })) as unknown as PageObj;
  return toDev(p);
}

const devProps = (x: DevFields) => ({
  ...(x.title !== undefined ? { Title: { title: plainRt(x.title) } } : {}),
  ...(x.kind !== undefined ? { Type: { select: { name: x.kind } } } : {}),
  ...(x.status !== undefined ? { Status: { select: { name: x.status } } } : {}),
  ...(x.note !== undefined ? { Note: { rich_text: longRt(x.note) } } : {}),
  ...(x.done !== undefined ? { "Done on": { date: x.done ? { start: x.done } : null } } : {}),
});

// Newest first. None yet when the database isn't there.
export async function listDev(): Promise<DevItem[]> {
  const db = await findDevDb();
  if (!db) return [];
  const rows = await queryAll(db, { sorts: [{ timestamp: "created_time", direction: "descending" }] });
  return rows.map(toDev).filter((x) => x.title);
}

export async function createDev(x: DevFields & { title: string }): Promise<DevItem> {
  const p = await newPage(await makeDevDb(), devProps({ kind: "Feature", status: "To do", ...x }));
  return toDev(p);
}

export async function updateDev(id: string, x: DevFields): Promise<DevItem> {
  await mine(id);
  const p = (await call(`/pages/${id}`, "PATCH", { properties: devProps(x) })) as unknown as PageObj;
  return toDev(p);
}

// ---------- Users database (accounts) ----------
// One row per account: the email and a salted hash of its password (never the password).
// Made in OPTI the first time someone signs up.

let usersDb: string | null | undefined; // undefined: not looked for yet; null: not made yet

async function findUsersDb(): Promise<string | null> {
  if (usersDb !== undefined) return usersDb;
  const kids = await children(await optiPageId());
  const hit = kids.find((b) => b.type === "child_database" && (b.child_database as { title?: string })?.title === "Users");
  return (usersDb = hit ? hit.id : null);
}

async function makeUsersDb(): Promise<string> {
  const found = await findUsersDb();
  if (found) return found;
  const db = await call("/databases", "POST", {
    parent: { type: "page_id", page_id: await optiPageId() },
    title: [{ type: "text", text: { content: "Users" } }],
    is_inline: false,
    properties: { Email: { title: {} }, Password: { rich_text: {} } },
  });
  return (usersDb = db.id as string);
}

export interface UserRow { id: string; email: string; hash: string }

export async function findUser(email: string): Promise<UserRow | null> {
  const db = await findUsersDb();
  if (!db) return null;
  const rows = await queryRaw(db, { filter: { property: "Email", title: { equals: email } } });
  const p = rows.find((r) => cleanEmail(txt(r.properties.Email)) === email);
  return p ? { id: p.id, email, hash: txt(p.properties.Password) } : null;
}

export async function createUser(email: string, hash: string): Promise<UserRow> {
  const p = (await call("/pages", "POST", {
    parent: { database_id: await makeUsersDb() },
    properties: { Email: { title: plainRt(email) }, Password: { rich_text: plainRt(hash) } },
  })) as unknown as PageObj;
  return { id: p.id, email, hash };
}

// Sets an account's own password (only used when OPTI_PASSWORD isn't set).
export async function setUserHash(id: string, hash: string) {
  await call(`/pages/${id}`, "PATCH", { properties: { Password: { rich_text: plainRt(hash) } } });
}

// ---------- Invites: the emails the owner added in Settings ----------
// Each one is a row in the Users database, so it can log in.

export async function listInvites(): Promise<string[]> {
  const db = await findUsersDb();
  if (!db) return [];
  const rows = await queryRaw(db, { sorts: [{ timestamp: "created_time", direction: "ascending" }] });
  return [...new Set(rows.map((r) => cleanEmail(txt(r.properties.Email))).filter(Boolean))];
}

export async function addInvite(email: string) {
  if (!(await findUser(email))) await createUser(email, "");
}

// Takes the email off the list. Its homework and notes in Notion stay.
export async function removeInvite(email: string) {
  const db = await findUsersDb();
  if (!db) return;
  const rows = await queryRaw(db, { filter: { property: "Email", title: { equals: email } } });
  for (const r of rows) if (cleanEmail(txt(r.properties.Email)) === email) await call(`/pages/${r.id}`, "PATCH", { archived: true });
}
