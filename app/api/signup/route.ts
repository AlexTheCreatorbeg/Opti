import { NextResponse } from "next/server";
import { AUTH_COOKIE, EMAIL_RE, cleanEmail, cookieOptions, hashPassword, maySignUp, sessionToken } from "@/lib/auth";
import { createUser, findUser } from "@/lib/notion";

const MIN_PW = 8;

// POST /api/signup (the Create account form) makes an account for an invited email
// (OPTI_SIGNUP) and logs it in.
export async function POST(req: Request) {
  const url = new URL(req.url);
  const form = await req.formData().catch(() => null);
  const email = cleanEmail(form?.get("email"));
  const pw = String(form?.get("password") || "");
  const back = (err: string) => NextResponse.redirect(new URL(`/login?new=1&err=${err}&email=${encodeURIComponent(email)}`, url), 303);
  if (!EMAIL_RE.test(email) || email.length > 200) return back("email");
  if (pw.length < MIN_PW || pw.length > 200) return back("short");
  if (!maySignUp(email)) {
    await new Promise((r) => setTimeout(r, 1000));
    return back("invite");
  }
  try {
    if (await findUser(email)) return back("taken");
    await createUser(email, await hashPassword(pw));
  } catch (e) {
    console.error("[signup] saving the account failed:", e);
    return back("down");
  }
  const token = sessionToken(email);
  if (!token) return back("down");
  const res = NextResponse.redirect(new URL("/", url), 303);
  res.cookies.set(AUTH_COOKIE, token, cookieOptions(url));
  return res;
}
