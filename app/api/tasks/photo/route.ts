import { claude, errorCode, hasClaudeKey, MODEL } from "@/lib/claude";
import { partsLabel } from "@/lib/homeworkPick";
import { createTask, listTasks, notionFail, setTaskAssigned, uploadImage } from "@/lib/notion";
import { homeworkPhotoPrompt } from "@/lib/prompts";
import { allSubjects, subjectFor } from "@/lib/subjectStore";
import { SUBJECTS, findSubject, subjectMode, type Subject } from "@/lib/subjects";
import type { FoundExercise, TaskRow } from "@/lib/types";

// Vercel's free plan stops a request after 300 s (its maximum); long Claude answers need all of it.
export const maxDuration = 300;

// The answer shape; the subject list includes the student's own subjects.
const schema = (subjects: Subject[]) => ({
  type: "object",
  properties: {
    subject: { type: "string", enum: [...subjects.map((x) => x.code), "none"] },
    exercises: {
      type: "array",
      items: {
        type: "object",
        properties: {
          page: { type: ["integer", "null"] },
          exercise: { type: "string" },
          name: { type: "string" },
          text: { type: "string" },
          image: { type: "integer" },
          figure: { type: "boolean" },
        },
        required: ["page", "exercise", "name", "text", "image", "figure"],
        additionalProperties: false,
      },
    },
  },
  required: ["subject", "exercises"],
  additionalProperties: false,
});

type Img = { data: string; mediaType: string };

const key = (page: number | null, ex: string) => `${page ?? "?"}|${ex.trim().toLowerCase().replace(/[^\w.]/g, "")}`;

// POST /api/tasks/photo, in two steps:
//   {mode: "scan", subject?, images}  Claude reads the exercises off the photos and
//     returns them as options, each marked if it's already in Notion. With no subject
//     (or "auto") Claude also decides which subject the photos belong to.
//   {mode: "save", subject, images, exercises}  the exercises become Homework rows in
//     Notion (photos attached to those that need a figure): the ones marked assigned as
//     homework, the rest as extra practice. One saved before as extra practice and now
//     assigned is moved to homework.
//   Both steps also work with pasted homework text ("text") instead of, or as well as, photos.
//   {mode: "subject", images, text}  only works out which school subject the material is.
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { mode?: string; subject?: string; page?: string; images?: Img[]; text?: string; exercises?: FoundExercise[] };
  const images = (Array.isArray(b.images) ? b.images : []).filter((i) => i && typeof i.data === "string" && i.mediaType === "image/jpeg").slice(0, 6);
  const text = typeof b.text === "string" ? b.text.trim().slice(0, 30000) : "";
  if (b.mode === "save") return save(b.subject, images, b.exercises);
  if (!images.length && !text) return Response.json({ code: "bad_request" }, { status: 400 });
  if (b.mode === "subject") return guess(req, images, text);
  return scan(req, b.subject, b.page, images, text);
}

async function scan(req: Request, subject: string | undefined, page: string | undefined, images: Img[], pasted: string) {
  if (!hasClaudeKey()) return Response.json({ code: "no_key" }, { status: 503 });
  const auto = !subject || subject === "auto";
  const subjects = await allSubjects().catch(() => SUBJECTS);
  let s = auto ? null : findSubject(subjects, subject) || null;
  if (!auto && !s) return Response.json({ code: "bad_request" }, { status: 400 });

  let found: FoundExercise[];
  try {
    const msg = await claude().beta.messages.create(
      {
        model: MODEL,
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "medium", format: { type: "json_schema", schema: schema(subjects) } },
        messages: [{
          role: "user",
          content: [
            ...images.map((i) => ({ type: "image" as const, source: { type: "base64" as const, media_type: "image/jpeg" as const, data: i.data } })),
            { type: "text" as const, text: homeworkPhotoPrompt(s, String(page || "").slice(0, 40), pasted, images.length, subjects) },
          ],
        }],
      },
      { signal: req.signal },
    );
    if (msg.stop_reason === "refusal") return Response.json({ code: "refused" }, { status: 422 });
    const text = msg.content.map((c) => (c.type === "text" ? c.text : "")).join("");
    const out = JSON.parse(text) as { subject: string; exercises: FoundExercise[] };
    if (auto) s = findSubject(subjects, out.subject) || null;
    found = (out.exercises || []).filter((e) => e.exercise && e.text).map((e) => ({ ...e, exercise: e.exercise.trim(), name: e.name.trim() }));
  } catch (e) {
    console.error("[tasks/photo] reading failed:", e);
    return Response.json({ code: e instanceof SyntaxError ? "invalid_json" : errorCode(e) }, { status: 502 });
  }
  if (!s) return Response.json({ subject: null, exercises: found });

  try {
    const code = s.code;
    const mine = (await listTasks()).filter((t) => t.subject === code);
    const have = new Map(mine.map((t) => [key(t.page, t.exercise), t]));
    // No page number on the photo: the same exercise number already saved counts as saved.
    const exNo = new Map(mine.map((t) => [key(null, t.exercise).slice(2), t]));
    const row = (e: FoundExercise) => have.get(key(e.page, e.exercise)) || (e.page == null ? exNo.get(key(null, e.exercise).slice(2)) : undefined);
    // assigned here says how a saved one is kept now; the student still picks afresh.
    return Response.json({ subject: code, exercises: found.map((e) => { const r = row(e); return { ...e, saved: !!r, assigned: r?.assigned ?? false }; }) });
  } catch (e) {
    return notionFail(e, "Checking Homework in Notion");
  }
}

async function guess(req: Request, images: Img[], pasted: string) {
  if (!hasClaudeKey()) return Response.json({ code: "no_key" }, { status: 503 });
  const subjects = (await allSubjects().catch(() => SUBJECTS)).filter((s) => subjectMode(s) === "school");
  try {
    const msg = await claude().beta.messages.create(
      {
        model: MODEL,
        max_tokens: 1000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: {
          effort: "low",
          format: {
            type: "json_schema",
            schema: { type: "object", properties: { subject: { type: "string", enum: [...subjects.map((x) => x.code), "none"] } }, required: ["subject"], additionalProperties: false },
          },
        },
        messages: [{
          role: "user",
          content: [
            ...images.map((i) => ({ type: "image" as const, source: { type: "base64" as const, media_type: "image/jpeg" as const, data: i.data } })),
            {
              type: "text" as const,
              text: `Which school subject is this study material from (homework, a study book page or notes)? The subjects:\n${subjects.map((x) => `${x.code}: ${x.name}`).join("\n")}\nReply with its code, or "none" if it fits none.` +
                (pasted ? `\n<material>\n${pasted.slice(0, 8000)}\n</material>` : ""),
            },
          ],
        }],
      },
      { signal: req.signal },
    );
    if (msg.stop_reason === "refusal") return Response.json({ code: "refused" }, { status: 422 });
    const out = JSON.parse(msg.content.map((c) => (c.type === "text" ? c.text : "")).join("")) as { subject: string };
    return Response.json({ subject: findSubject(subjects, out.subject)?.code || null });
  } catch (e) {
    console.error("[tasks/photo] subject failed:", e);
    return Response.json({ code: e instanceof SyntaxError ? "invalid_json" : errorCode(e) }, { status: 502 });
  }
}

async function save(subject: string | undefined, images: Img[], list: FoundExercise[] | undefined) {
  const s = await subjectFor(subject);
  const picked = (Array.isArray(list) ? list : [])
    .filter((e) => e && typeof e.exercise === "string" && e.exercise.trim() && typeof e.text === "string" && typeof e.name === "string")
    .slice(0, 40);
  if (!s || !picked.length) return Response.json({ code: "bad_request" }, { status: 400 });
  try {
    const mine = (await listTasks()).filter((t) => t.subject === s.code);
    const have = new Map(mine.map((t) => [key(t.page, t.exercise), t]));
    const created: TaskRow[] = [];
    const promoted: TaskRow[] = []; // saved before as extra practice, now set as homework
    const skipped: string[] = [];
    for (const e of picked) {
      const page = typeof e.page === "number" ? e.page : null;
      const k = key(page, e.exercise);
      const assigned = e.assigned === true;
      const parts = assigned && Array.isArray(e.parts) ? e.parts.filter((p) => typeof p === "string" && /^[a-zčęėįšųūž]$/.test(p)).slice(0, 12) : [];
      const label = `${e.exercise.trim()}${parts.length ? " " + partsLabel(parts) : ""} · ${e.name.trim()}`.slice(0, 200);
      const old = have.get(k);
      if (old) {
        if (assigned && !old.assigned) {
          await setTaskAssigned(old.id, true);
          promoted.push({ ...old, assigned: true });
        } else skipped.push(label);
        continue;
      }
      const img = images[e.image] || images[0];
      const upload = e.figure && img ? await uploadImage(Buffer.from(img.data, "base64"), "image/jpeg", `${s.code}-p${page ?? "x"}-${e.exercise.trim()}.jpg`) : null;
      const md = (parts.length ? `**Homework: only ${parts.length === 1 ? "part" : "parts"} ${partsLabel(parts)}**\n\n` : "") + e.text.slice(0, 20000);
      const row = await createTask({ subject: s.code, title: label, page, exercise: e.exercise.trim(), md, assigned, imageUpload: upload });
      have.set(k, row);
      created.push(row);
    }
    return Response.json({ subject: s.code, created, promoted, skipped });
  } catch (e) {
    return notionFail(e, "Saving the exercises to Notion");
  }
}
