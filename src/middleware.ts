import { NextRequest, NextResponse } from "next/server";

export function middleware(req: NextRequest) {
  const expectedPin = process.env.ACCESS_PIN?.trim();
  if (!expectedPin) return NextResponse.next();

  const { pathname } = req.nextUrl;
  if (
    pathname.startsWith("/login") ||
    pathname.startsWith("/api/auth") ||
    pathname.startsWith("/_next") ||
    pathname === "/robots.txt" ||
    pathname === "/icon.svg" ||
    (pathname === "/api/sync" && req.headers.get("x-cron-secret") === expectedPin)
  ) {
    return NextResponse.next();
  }

  const cookiePin = req.cookies.get("dbl_pulse_pin")?.value;
  if (cookiePin !== expectedPin) {
    return NextResponse.redirect(new URL("/login", req.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!favicon.ico).*)"],
};
