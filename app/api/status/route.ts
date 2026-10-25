import { readFile } from "node:fs/promises";
import path from "node:path";
import { hasClaudeKey } from "@/lib/claude";

// Which services are configured, plus the one-time seed (data/opti-seed.json)
// carried over from the claude.ai artifact, if that file exists.
export async function GET() {
  let seed: unknown = null;
  try {
    seed = JSON.parse(await readFile(path.join(process.cwd(), "data", "opti-seed.json"), "utf8"));
  } catch {}
  return Response.json({ claude: hasClaudeKey(), notion: !!process.env.NOTION_TOKEN, seed });
}
