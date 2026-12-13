import "server-only";
import { mdToBlocks, type NBlock } from "./md2notion";
import { me } from "./session";
import type { SubjectCode } from "./subjects";
import type { TaskRow, TaskStatus } from "./types";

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

// ---------- Homework database in OPTI ----------

export const HOMEWORK_DB = "3f4af48986db8133b920ff3e440ea0d6";

type Prop = { type: string; [k: string]: unknown };
interface PageObj { id: string; url: string; created_time: string; properties: Record<string, Prop> }

const txt = (p?: Prop) => {
  const list = p ? (p[p.type] as RichText[] | undefined) : undefined;
  return Array.isArray(list) ? list.map((r) => r.plain_text).join("") : "";
};
const sel = (p?: Prop) => (p?.select as { name?: string } | null | undefined)?.name || "";
const plainRt = (s: string) => [{ type: "text", text: { content: s.slice(0, 1900) } }];

// ---------- Owner: whose rows Opti shows ----------
// Each row has an Owner column from when Opti had accounts. With OPTI_OWNER_EMAIL set,
// Opti shows that email's rows and the rows from before accounts (Owner empty), and
// marks new rows with it. Without it, every row is shown (see lib/session.ts).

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

const cleanEmail = (s: string) => s.trim().toLowerCase();

async function ownerFilter() {
  const u = await me();
  if (!u.email) return null;
  return { or: [{ property: OWNER, rich_text: { equals: u.email } }, { property: OWNER, rich_text: { is_empty: true } }] };
}

// A new row in a database, marked as the owner's.
async function newPage(db: string, properties: Record<string, unknown>): Promise<PageObj> {
  const u = await me();
  await withOwner(db);
  return (await call("/pages", "POST", { parent: { database_id: db }, properties: { ...properties, ...(u.email ? { [OWNER]: { rich_text: plainRt(u.email) } } : {}) } })) as unknown as PageObj;
}

// Reads a page and makes sure it's one Opti shows, before it reads or changes it.
async function mine(id: string): Promise<PageObj> {
  const u = await me();
  const p = (await call(`/pages/${id}`)) as unknown as PageObj;
  const owner = cleanEmail(txt(p.properties?.[OWNER]));
  if (!u.email || !owner || owner === u.email) return p;
  throw new NotionError("not_shared", "Opti can't find that page.");
}

async function queryAll(db: string, body: Record<string, unknown>): Promise<PageObj[]> {
  await withOwner(db);
  const own = await ownerFilter();
  const filter = own && body.filter ? { and: [own, body.filter] } : own || body.filter;
  return queryRaw(db, filter ? { ...body, filter } : body);
}

// Every row a query finds, page by page.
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
