import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, isAdminRequestCookie } from "@/lib/shared/auth";

/** Admin pages require a session. (API routes check authorization themselves.) */
export async function middleware(request: NextRequest) {
  if (await isAdminRequestCookie(request.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = `?next=${encodeURIComponent(request.nextUrl.pathname)}`;
  return NextResponse.redirect(url);
}

export const config = { matcher: ["/admin", "/admin/:path*"] };
