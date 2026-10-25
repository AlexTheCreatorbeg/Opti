import { NextResponse } from "next/server";
import { AUTH_COOKIE, authToken, password, sameText } from "@/lib/auth";

// POST /api/login (the login form) sets the cookie when the password is right.
export async function POST(req: Request) {
  const pw = password();
  const url = new URL(req.url);
  const form = await req.formData().catch(() => null);
  const given = String(form?.get("password") || "").trim();
  if (!pw || !given || !sameText(authToken(given), authToken(pw))) {
    await new Promise((r) => setTimeout(r, 1000)); // slows down guessing
    return NextResponse.redirect(new URL("/login?wrong=1", url), 303);
  }
  const res = NextResponse.redirect(new URL("/", url), 303);
  res.cookies.set(AUTH_COOKIE, authToken(pw), {
    httpOnly: true,
    secure: url.protocol === "https:",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  return res;
}
