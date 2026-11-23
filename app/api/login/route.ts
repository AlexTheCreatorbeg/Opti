import { NextResponse } from "next/server";
import { AUTH_COOKIE, checkPassword, cleanEmail, cookieOptions, sessionToken } from "@/lib/auth";
import { findUser } from "@/lib/notion";

// POST /api/login (the login form) sets the login cookie when the email and password are right.
export async function POST(req: Request) {
  const url = new URL(req.url);
  const form = await req.formData().catch(() => null);
  const email = cleanEmail(form?.get("email"));
  const pw = String(form?.get("password") || "");
  const back = (err: string) => NextResponse.redirect(new URL(`/login?err=${err}&email=${encodeURIComponent(email)}`, url), 303);
  let user = null;
  try {
    user = email && pw ? await findUser(email) : null;
  } catch (e) {
    console.error("[login] reading Users failed:", e);
    return back("down");
  }
  if (!user || !(await checkPassword(pw, user.hash))) {
    await new Promise((r) => setTimeout(r, 1000)); // slows down guessing
    return back("wrong");
  }
  const token = sessionToken(user.email);
  if (!token) return back("down");
  const res = NextResponse.redirect(new URL("/", url), 303);
  res.cookies.set(AUTH_COOKIE, token, cookieOptions(url));
  return res;
}
