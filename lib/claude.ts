import "server-only";
import Anthropic from "@anthropic-ai/sdk";

export const MODEL = process.env.OPTI_MODEL || "claude-opus-5-5";

let client: Anthropic | null = null;
export function claude() {
  if (!client) client = new Anthropic();
  return client;
}

export const hasClaudeKey = () => !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);

// Error codes the client knows how to word, mirroring the artifact's copy.
export type ClaudeErrorCode = "no_key" | "auth" | "rate_limited" | "refused" | "prompt_too_large" | "schema" | "overloaded" | "empty" | "invalid_json" | "unknown";

export function errorCode(e: unknown): ClaudeErrorCode {
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return "auth";
  if (e instanceof Anthropic.RateLimitError) return "rate_limited";
  // The answer's JSON shape was too big or complex for Claude, not the student's task.
  if (e instanceof Anthropic.BadRequestError && /schema|grammar/i.test(e.message)) return "schema";
  if (e instanceof Anthropic.BadRequestError) return /too long|too large|context/i.test(e.message) ? "prompt_too_large" : "unknown";
  if (e instanceof Anthropic.InternalServerError) return "overloaded";
  if (e instanceof Anthropic.APIError && e.status === 529) return "overloaded";
  return "unknown";
}
