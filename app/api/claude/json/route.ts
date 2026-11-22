import { claude, errorCode, hasClaudeKey, MODEL } from "@/lib/claude";
import { photoContent, type UserContent } from "@/lib/photoContent";
import { TIMETABLE_PROMPT } from "@/lib/prompts";
import { PHYS_SECTIONS, PHYS_SPLIT_SCHEMA, physSchema, type PhysSection } from "@/lib/physSolve";
import { SOLVE_MAP_SCHEMA } from "@/lib/solveMap";
import { STEP_WORK_SCHEMA } from "@/lib/stepWork";
import { MATH_DIAGRAM_SCHEMA } from "@/lib/mathDiagram";
import { ESSAY_REPORT_SCHEMA, ESSAY_TASK_SCHEMA, PART_CHECK_SCHEMA } from "@/lib/engWriting";
import { VBE_SCHEMAS } from "@/lib/vbeReading";
import { SELF_TEST_SCHEMA } from "@/lib/selfTest";

// Vercel's free plan stops a request after 300 s (its maximum); long Claude answers need all of it.
export const maxDuration = 300;

const SCHEMAS = {
  cards: {
    type: "object",
    properties: {
      title: { type: "string" },
      cards: {
        type: "array",
        items: {
          type: "object",
          properties: { q: { type: "string" }, a: { type: "string" } },
          required: ["q", "a"],
          additionalProperties: false,
        },
      },
    },
    required: ["title", "cards"],
    additionalProperties: false,
  },
  synonyms: {
    type: "object",
    properties: {
      title: { type: "string" },
      cards: {
        type: "array",
        items: {
          type: "object",
          properties: {
            word: { type: "string" },
            pos: { type: "string" },
            synonyms: { type: "array", items: { type: "string" } },
            definition: { type: "string" },
            example: { type: "string" },
            tip: { type: "string" },
          },
          required: ["word", "pos", "synonyms", "definition", "example", "tip"],
          additionalProperties: false,
        },
      },
    },
    required: ["title", "cards"],
    additionalProperties: false,
  },
  words: {
    type: "object",
    properties: {
      title: { type: "string" },
      cards: {
        type: "array",
        items: {
          type: "object",
          properties: {
            word: { type: "string" },
            pos: { type: "string", enum: ["noun", "verb", "adjective", "adverb", "phrasal verb", "idiom", "phrase", "preposition", "conjunction", "other"] },
            synonyms: { type: "array", items: { type: "string" } },
            definition: { type: "string" },
            sentence: { type: "string" },
            form: { type: "string" },
            lt: { type: "string" },
            example: { type: "string" },
            tip: { type: "string" },
          },
          required: ["word", "pos", "synonyms", "definition", "sentence", "form", "lt", "example", "tip"],
          additionalProperties: false,
        },
      },
    },
    required: ["title", "cards"],
    additionalProperties: false,
  },
  vocab: {
    type: "object",
    properties: {
      title: { type: "string" },
      words: {
        type: "array",
        items: {
          type: "object",
          properties: {
            word: { type: "string" },
            pos: { type: "string" },
            meaning: { type: "string" },
            lt: { type: "string" },
            example: { type: "string" },
          },
          required: ["word", "pos", "meaning", "lt", "example"],
          additionalProperties: false,
        },
      },
    },
    required: ["title", "words"],
    additionalProperties: false,
  },
  theory: {
    type: "object",
    properties: { title: { type: "string" }, md: { type: "string" } },
    required: ["title", "md"],
    additionalProperties: false,
  },
  names: {
    type: "object",
    properties: { names: { type: "array", items: { type: "string" } } },
    required: ["names"],
    additionalProperties: false,
  },
  topics: {
    type: "object",
    properties: {
      topics: {
        type: "array",
        items: {
          type: "object",
          properties: { name: { type: "string" }, items: { type: "array", items: { type: "integer" } } },
          required: ["name", "items"],
          additionalProperties: false,
        },
      },
    },
    required: ["topics"],
    additionalProperties: false,
  },
  poem: {
    type: "object",
    properties: {
      title: { type: "string" },
      author: { type: "string" },
      stanzas: { type: "array", items: { type: "array", items: { type: "string" } } },
    },
    required: ["title", "author", "stanzas"],
    additionalProperties: false,
  },
  poemhelp: {
    type: "object",
    properties: {
      title: { type: "string" },
      author: { type: "string" },
      about: { type: "string" },
      help: {
        type: "array",
        items: {
          type: "object",
          properties: { gist: { type: "string" }, picture: { type: "string" } },
          required: ["gist", "picture"],
          additionalProperties: false,
        },
      },
    },
    required: ["title", "author", "about", "help"],
    additionalProperties: false,
  },
  essaycheck: PART_CHECK_SCHEMA,
  essaytask: ESSAY_TASK_SCHEMA,
  essayreport: ESSAY_REPORT_SCHEMA,
  selftest: SELF_TEST_SCHEMA,
  timetable: {
    type: "object",
    properties: {
      source: { type: "string" },
      days: {
        type: "array",
        items: {
          type: "object",
          properties: {
            day: { type: "string" },
            lessons: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  n: { type: "integer" },
                  start: { type: ["string", "null"] },
                  end: { type: ["string", "null"] },
                  subject: { type: "string" },
                  room: { type: ["string", "null"] },
                },
                required: ["n", "start", "end", "subject", "room"],
                additionalProperties: false,
              },
            },
          },
          required: ["day", "lessons"],
          additionalProperties: false,
        },
      },
    },
    required: ["source", "days"],
    additionalProperties: false,
  },
} as const;

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;
type ImageType = (typeof IMAGE_TYPES)[number];

// One JSON answer: flashcards, an English word list, an essay paragraph checked, homework grouped into topics, a theory
// note from material or names for notes from a prompt, a poem read off photos or memory
// hints for one, or a timetable from a photo.
export async function POST(req: Request) {
  if (!hasClaudeKey()) return Response.json({ code: "no_key" }, { status: 503 });
  const b = (await req.json().catch(() => ({}))) as { kind?: string; section?: string; prompt?: string; image?: string; mediaType?: string; images?: unknown; pagePhotos?: unknown; effort?: string };
  // Solve Map and Physics Solve follow Solve's speed setting; naming notes is quick; everything else thinks at "medium".
  const solve = b.kind === "solvemap" || b.kind === "physsolve" || b.kind === "stepwork" || b.kind === "mathdiagram";
  // Reading a physics exercise into its parts (physsplit) is quick too.
  const effort = solve && (b.effort === "low" || b.effort === "high") ? b.effort : b.kind === "names" || b.kind === "physsplit" ? "low" : "medium";

  let content: UserContent;
  let schema: (typeof SCHEMAS)[keyof typeof SCHEMAS] | (typeof VBE_SCHEMAS)[keyof typeof VBE_SCHEMAS] | typeof SOLVE_MAP_SCHEMA | typeof STEP_WORK_SCHEMA | typeof MATH_DIAGRAM_SCHEMA | ReturnType<typeof physSchema> | typeof PHYS_SPLIT_SCHEMA;
  if ((solve || b.kind === "physsplit") && typeof b.prompt === "string") {
    content = await photoContent(b.prompt, b.images, b.pagePhotos);
    const sec = (b.section && Object.hasOwn(PHYS_SECTIONS, b.section) ? b.section : "work") as PhysSection;
    schema = b.kind === "solvemap" ? SOLVE_MAP_SCHEMA : b.kind === "stepwork" ? STEP_WORK_SCHEMA : b.kind === "mathdiagram" ? MATH_DIAGRAM_SCHEMA : b.kind === "physsplit" ? PHYS_SPLIT_SCHEMA : physSchema(sec);
  } else if ((b.kind === "cards" || b.kind === "synonyms" || b.kind === "words" || b.kind === "vocab" || b.kind === "topics" || b.kind === "theory" || b.kind === "names" || b.kind === "poem" || b.kind === "poemhelp" || b.kind === "essaycheck" || b.kind === "essaytask" || b.kind === "essayreport" || b.kind === "selftest") && typeof b.prompt === "string") {
    content = await photoContent(b.prompt, b.images, b.pagePhotos);
    schema = SCHEMAS[b.kind];
  } else if (b.kind === "vbe" && typeof b.prompt === "string" && b.section && Object.hasOwn(VBE_SCHEMAS, b.section)) {
    // One part of an English VBE reading paper; nothing uploaded.
    content = b.prompt.slice(0, 20000);
    schema = VBE_SCHEMAS[b.section as keyof typeof VBE_SCHEMAS];
  } else if (b.kind === "timetable" && typeof b.image === "string" && IMAGE_TYPES.includes(b.mediaType as ImageType)) {
    content = [
      { type: "image", source: { type: "base64", media_type: b.mediaType as ImageType, data: b.image } },
      { type: "text", text: TIMETABLE_PROMPT },
    ];
    schema = SCHEMAS.timetable;
  } else {
    return Response.json({ code: "bad_request" }, { status: 400 });
  }

  try {
    // Streamed only so the SDK allows a long answer; just the final message is used.
    const msg = await claude().beta.messages.stream(
      {
        model: MODEL,
        max_tokens: solve || b.kind === "selftest" ? 64000 : 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort, format: { type: "json_schema", schema } },
        messages: [{ role: "user", content }],
      },
      { signal: req.signal },
    ).finalMessage();
    if (msg.stop_reason === "refusal") return Response.json({ code: "refused" }, { status: 422 });
    // Cut off before the JSON closed: the answer was too long for one request.
    if (msg.stop_reason === "max_tokens") return Response.json({ code: "too_long" }, { status: 502 });
    const text = msg.content.map((c) => (c.type === "text" ? c.text : "")).join("");
    if (!text.trim()) return Response.json({ code: "empty" }, { status: 502 });
    try {
      const data = JSON.parse(text);
      // The exercise's own drawing is in one of the photos: send that photo back, so the
      // browser can cut the figure out of it (Notion's photos never reach the browser otherwise).
      if (b.kind === "mathdiagram" && Array.isArray(content)) {
        const pics = content.filter((c) => c.type === "image");
        const pic = pics[Number.isInteger(data?.book?.photo) ? data.book.photo : -1];
        if (pic) return Response.json({ data, photo: { data: pic.source.data, mediaType: pic.source.media_type } });
      }
      return Response.json({ data });
    } catch {
      return Response.json({ code: "invalid_json" }, { status: 502 });
    }
  } catch (e) {
    console.error("[claude/json] failed:", e);
    return Response.json({ code: errorCode(e) }, { status: 502 });
  }
}
