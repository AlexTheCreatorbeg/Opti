import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { AUTH_COOKIE, EMAIL_RE, checkPassword, cleanEmail, cookieOptions, hashPassword, mayJoin, nobodyInvited, sameText, sessionToken, sharedPassword } from "@/lib/auth";
import { createUser, findUser, setUserHash, type UserRow } from "@/lib/notion";

const MIN_PW = 8;
const slow = () => new Promise((r) => setTimeout(r, 1000)); // slows down guessing

const digest = (s: string) => createHash("sha256").update(s).digest("hex");

// POST /api/login (the login form). Only chosen emails get in: OPTI_OWNER_EMAIL, OPTI_SIGNUP,
// and the emails the owner invites in Settings (rows of the Users database).
// With OPTI_PASSWORD set, every chosen email logs in with that one password.
// Without it, the first time a chosen email logs in, the password typed becomes that account's password.
// After that, only that password works. No emails are ever sent.
export async function POST(req: Request) {
  const url = new URL(req.url);
  const form = await req.formData().catch(() => null);
  const email = cleanEmail(form?.get("email"));
  const pw = String(form?.get("password") || "");
  const back = (err: string) => NextResponse.redirect(new URL(`/login?err=${err}&email=${encodeURIComponent(email)}`, url), 303);
  if (!EMAIL_RE.test(email) || email.length > 200) return back("email");
  if (!pw) return back("wrong");
  let user: UserRow | null;
  try {
    user = await findUser(email);
  } catch (e) {
    console.error("[login] Notion Users database failed:", e);
    return back("down");
  }
  if (!user && !mayJoin(email)) {
    await slow();
    return back(nobodyInvited() ? "setup" : "invite");
  }
  const shared = sharedPassword();
  if (shared) {
    if (!sameText(digest(pw.trim()), digest(shared))) {
      await slow();
      return back("wrong");
    }
    return loggedIn(email, url, back);
  }
  try {
    if (!user?.hash) {
      // A chosen email's first login: this password becomes theirs.
      if (pw.length < MIN_PW || pw.length > 200) return back("short");
      const hash = await hashPassword(pw);
      if (user) await setUserHash(user.id, hash);
      else user = await createUser(email, hash);
    } else if (!(await checkPassword(pw, user.hash))) {
      await slow();
      return back("wrong");
    }
  } catch (e) {
    console.error("[login] Notion Users database failed:", e);
    return back("down");
  }
  return loggedIn(email, url, back);
}

function loggedIn(email: string, url: URL, back: (err: string) => NextResponse) {
  const token = sessionToken(email);
  if (!token) return back("down");
  const res = NextResponse.redirect(new URL("/", url), 303);
  res.cookies.set(AUTH_COOKIE, token, cookieOptions(url));
  return res;
}
