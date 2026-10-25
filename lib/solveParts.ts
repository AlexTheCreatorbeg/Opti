// Splits a Solve answer into its four parts (see solveRules in prompts.ts) so the
// result can show one part at a time. Works on a half-streamed answer too.

export type PartKey = "exercise" | "formulas" | "practice" | "solution";
export const PART_KEYS: PartKey[] = ["exercise", "formulas", "practice", "solution"];
export type SolveParts = Record<PartKey, string>;

// A heading line: "**Užduotis**:", "**1. Pagrindinės formulės**", "### 2. Pasitreniruok" and so on.
// Headings are bold or "#" headings, never plain text.
const TASK_HEAD = /^\s*(?:#{1,4}\s*(?:\*\*)?|\*\*)\s*(?:Užduotis|Task)\b/i;
// Explore's lessons open with "**Topic**" / "**Tema**". School answers often name the topic inside
// part 1 ("**Tema:** Logaritmai"), so these only start the first part before any numbered one.
const TOPIC_HEAD = /^\s*(?:#{1,4}\s*(?:\*\*)?|\*\*)\s*(?:Tema|Topic)\b/i;
const NUM_HEAD = /^\s*(?:#{1,4}\s*(?:\*\*)?|\*\*)\s*([123])\.\s*([^\n]*)/;
const NUM_WORDS: Record<string, RegExp> = {
  "1": /formul|rule|taisykl|theor|teorij|idea|idėj/i,
  "2": /pasitreniruok|practi/i,
  "3": /pilnas|full|sprendim|answer|atsakym|išsam|explan/i,
};
const NUM_PART: Record<string, PartKey> = { "1": "formulas", "2": "practice", "3": "solution" };

function headKind(line: string, numbered: boolean): PartKey | null {
  if (TASK_HEAD.test(line) || (!numbered && TOPIC_HEAD.test(line))) return "exercise";
  const m = line.match(NUM_HEAD);
  return m && NUM_WORDS[m[1]].test(m[2]) ? NUM_PART[m[1]] : null;
}

// What follows the bold heading on the same line, e.g. the task text after "**Užduotis**:".
function afterHead(line: string) {
  if (/^\s*#/.test(line)) return "";
  return line.replace(/^\s*\*\*[^*]*\*\*\s*:?\s*/, "").replace(/^\s*\*\*\s*/, "");
}

// Returns null when the answer isn't shaped like a Solve answer (then it is shown whole).
export function splitSolve(text: string): SolveParts | null {
  const out: Record<PartKey, string[]> = { exercise: [], formulas: [], practice: [], solution: [] };
  const pre: string[] = [];
  let part: PartKey | null = null;
  let task = ""; // "## heading" of the current task when several were solved together
  const seen = new Set<PartKey>();
  let found = 0;
  let numbered = false; // a numbered part (1–3) has started for the current task
  for (const line of String(text || "").split("\n")) {
    const k = headKind(line, numbered);
    if (k) {
      part = k;
      numbered = k !== "exercise";
      found++;
      if (task && !seen.has(k)) { out[k].push((out[k].length ? "\n" : "") + "### " + task); seen.add(k); }
      const rest = afterHead(line);
      if (rest.trim()) out[k].push(rest);
      continue;
    }
    const h = line.match(/^##\s+(.+)$/);
    if (h && !/^#{3}/.test(line)) { task = h[1].trim(); seen.clear(); part = null; numbered = false; continue; }
    if (part) out[part].push(line);
    else pre.push(line);
  }
  if (!found) return null;
  const parts = Object.fromEntries(PART_KEYS.map((k) => [k, out[k].join("\n").trim()])) as SolveParts;
  if (!parts.exercise && pre.join("").trim()) parts.exercise = pre.join("\n").trim();
  return parts;
}

// What each part is called on screen, by subject kind and mode.
const SCHOOL_LABEL: Record<PartKey, string> = { exercise: "Exercise", formulas: "Key formulas", practice: "Practice", solution: "Full solution" };
const LEARN_LABEL: Record<PartKey, string> = { exercise: "Topic", formulas: "Key ideas", practice: "Practice", solution: "Full explanation" };
export function partLabel(k: PartKey, kind: string, mode: "school" | "explore"): string {
  if (mode === "explore") return LEARN_LABEL[k];
  if (k === "formulas" && (kind === "lt" || kind === "eng" || kind === "lang")) return "Key rules";
  if (k === "formulas" && kind === "general") return "Key theory";
  return SCHOOL_LABEL[k];
}

// The heading a part starts with when Opti writes it itself (the exercise from Notion),
// or when Claude's part came back without one. splitSolve recognises all of these.
export const PART_HEAD: Record<PartKey, string> = { exercise: "**Task**:", formulas: "**1. Key formulas**", practice: "**2. Practice**", solution: "**3. Full solution**" };

// Joins parts written separately into one answer in the usual shape, so it splits,
// copies and saves like an answer written in one go.
export function joinParts(raw: Partial<Record<PartKey, string>>): string {
  return PART_KEYS.filter((k) => raw[k]?.trim())
    .map((k) => {
      const t = raw[k]!.trim();
      return /^(\*\*|#)/.test(t) ? t : PART_HEAD[k] + "\n" + t;
    })
    .join("\n\n");
}

// Several tasks solved together: every part holds each task under its own "### " heading
// (see solvePrompt). Splits the parts back into one set per task, so the workspace can show
// one exercise at a time. The exercise part names the tasks; the other parts are matched to
// them by heading, else by order. Returns null for a single task.
export function splitTasks(parts: SolveParts): { title: string; parts: SolveParts }[] | null {
  const chunks = (text: string) => {
    const out: { head: string; body: string[] }[] = [];
    const pre: string[] = []; // text before the first task, e.g. formulas shared by all of them
    for (const line of text.split("\n")) {
      const h = line.match(/^###\s+(.+)$/);
      if (h) out.push({ head: h[1].trim(), body: [] });
      else (out.length ? out[out.length - 1].body : pre).push(line);
    }
    const shared = pre.join("\n").trim();
    if (!out.length) return shared ? [{ head: "", body: [shared] }] : [];
    return shared ? out.map((c) => ({ head: c.head, body: [shared, "", ...c.body] })) : out;
  };
  const norm = (s: string) => s.replace(/[*_`]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
  const tasks = chunks(parts.exercise);
  if (tasks.length < 2) return null;
  const rest = Object.fromEntries(PART_KEYS.filter((k) => k !== "exercise").map((k) => [k, chunks(parts[k])]));
  return tasks.map((t, i) => {
    const pick = (k: PartKey) => {
      const list = rest[k];
      const c = list.find((x) => norm(x.head) === norm(t.head)) || (list.length === 1 && !list[0].head ? list[0] : list[i]);
      return c ? c.body.join("\n").trim() : "";
    };
    return {
      title: t.head.replace(/[*_`]/g, ""),
      parts: { exercise: t.body.join("\n").trim(), formulas: pick("formulas"), practice: pick("practice"), solution: pick("solution") },
    };
  });
}
