import { hasClaudeKey } from "@/lib/claude";

// Which services are configured.
export async function GET() {
  return Response.json({ claude: hasClaudeKey(), notion: !!process.env.NOTION_TOKEN });
}
