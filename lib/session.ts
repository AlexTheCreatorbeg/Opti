import "server-only";

// Opti has no accounts any more: whoever opens it is the owner. Rows in Notion still
// carry the Owner column from when there were accounts. With OPTI_OWNER_EMAIL set, Opti
// shows the owner's rows and the rows from before accounts; without it, every row.
export async function me(): Promise<{ email: string }> {
  const email = String(process.env.OPTI_OWNER_EMAIL || "").trim().replace(/^["'<\s]+|["'>\s]+$/g, "").toLowerCase();
  return { email };
}
