import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, authToken, password, sameText } from "@/lib/auth";

// Every page and API call needs the login cookie, except the login screen itself.
export function proxy(req: NextRequest) {
  const pw = password();
  const api = req.nextUrl.pathname.startsWith("/api/");
  if (!pw) {
    // Locally Opti stays open without a password; online it stays shut until one is set.
    if (process.env.NODE_ENV !== "production") return NextResponse.next();
    const msg = "OPTI_PASSWORD is not set, so Opti stays locked.";
    return api ? NextResponse.json({ code: "locked", error: msg }, { status: 503 }) : new NextResponse(msg, { status: 503 });
  }
  const c = req.cookies.get(AUTH_COOKIE)?.value || "";
  if (c && sameText(c, authToken(pw))) return NextResponse.next();
  if (api) return NextResponse.json({ code: "locked", error: "Log in to Opti again." }, { status: 401 });
  return NextResponse.redirect(new URL("/login", req.url));
}

export const config = {
  matcher: ["/((?!login|api/login|_next/static|_next/image|icon.svg|apple-icon.png|favicon.ico).*)"],
};
