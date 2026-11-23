import "server-only";
import { cookies } from "next/headers";
import { AUTH_COOKIE, ownerEmail, sessionEmail } from "./auth";

export class NotLoggedIn extends Error {}

// The email of whoever made this request. Read again from the signed cookie here,
// so no route trusts anything the browser says about who it is.
export async function me(): Promise<{ email: string; owner: boolean }> {
  const email = sessionEmail((await cookies()).get(AUTH_COOKIE)?.value);
  if (!email) throw new NotLoggedIn("Log in to Opti again.");
  return { email, owner: !!ownerEmail() && email === ownerEmail() };
}
