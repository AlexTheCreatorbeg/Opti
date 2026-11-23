import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, sessionEmail } from "@/lib/auth";

// Every page and API call needs a logged-in account, except the login screen itself.
export function proxy(req: NextRequest) {
  const api = req.nextUrl.pathname.startsWith("/api/");
  if (!process.env.NOTION_TOKEN && !process.env.AUTH_SECRET) {
    // Accounts live in Notion. Locally without it Opti stays open; online it stays shut.
    if (process.env.NODE_ENV !== "production") return NextResponse.next();
    const msg = "NOTION_TOKEN is not set, so Opti can't check accounts and stays locked.";
    return api ? NextResponse.json({ code: "locked", error: msg }, { status: 503 }) : new NextResponse(msg, { status: 503 });
  }
  if (sessionEmail(req.cookies.get(AUTH_COOKIE)?.value)) return NextResponse.next();
  if (api) return NextResponse.json({ code: "locked", error: "Log in to Opti again." }, { status: 401 });
  return NextResponse.redirect(new URL("/login", req.url));
}

export const config = {
  matcher: ["/((?!login|api/login|api/signup|api/logout|_next/static|_next/image|icon.svg|apple-icon.png|favicon.ico).*)"],
};
