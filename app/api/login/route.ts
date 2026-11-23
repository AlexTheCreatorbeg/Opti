import { NextResponse } from "next/server";
import { AUTH_COOKIE, EMAIL_RE, checkPassword, cleanEmail, cookieOptions, hashPassword, mayJoin, nobodyInvited, sessionToken } from "@/lib/auth";
import { createUser, findUser } from "@/lib/notion";

const MIN_PW = 8;
const slow = () => new Promise((r) => setTimeout(r, 1000)); // slows down guessing

// POST /api/login (the login form). Only chosen emails (OPTI_OWNER_EMAIL, OPTI_SIGNUP) get in.
// The first time a chosen email logs in, the password typed becomes that account's password.
// After that, only that password works. No emails are ever sent.
export async function POST(req: Request) {
  const url = new URL(req.url);
  const form = await req.formData().catch(() => null);
  const email = cleanEmail(form?.get("email"));
  const pw = String(form?.get("password") || "");
  const back = (err: string) => NextResponse.redirect(new URL(`/login?err=${err}&email=${encodeURIComponent(email)}`, url), 303);
  if (!EMAIL_RE.test(email) || email.length > 200) return back("email");
  if (!pw) return back("wrong");
  if (!mayJoin(email)) {
    await slow();
    return back(nobodyInvited() ? "setup" : "invite");
  }
  let user;
  try {
    user = await findUser(email);
    if (!user) {
      // A chosen email's first login: this password becomes theirs.
      if (pw.length < MIN_PW || pw.length > 200) return back("short");
      user = await createUser(email, await hashPassword(pw));
    } else if (!(await checkPassword(pw, user.hash))) {
      await slow();
      return back("wrong");
    }
  } catch (e) {
    console.error("[login] Notion Users database failed:", e);
    return back("down");
  }
  const token = sessionToken(user.email);
  if (!token) return back("down");
  const res = NextResponse.redirect(new URL("/", url), 303);
  res.cookies.set(AUTH_COOKIE, token, cookieOptions(url));
  return res;
}
