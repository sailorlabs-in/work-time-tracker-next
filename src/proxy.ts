import NextAuth from "next-auth";
import { authConfig } from "@/lib/auth.config";
import { NextResponse } from "next/server";

const { auth } = NextAuth(authConfig);

// Public routes — never require authentication
const publicRoutes = [
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  "/api/auth", // includes register, signup-policy, verify-email, forgot/reset-password
  "/api/health",
  "/api/server-time",
  "/api/cron", // protected by CRON_SECRET inside the handlers
];

export default auth((req) => {
  const { pathname } = req.nextUrl;
  const isAuthenticated = !!req.auth;

  const isPublicRoute = publicRoutes.some((route) =>
    pathname.startsWith(route),
  );

  if (!isAuthenticated && !isPublicRoute && pathname !== "/") {
    // API callers get a JSON 401 instead of an HTML redirect, so fetch()
    // sees a failure (and the offline queue keeps the request) rather than a
    // 200 login page.
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    return NextResponse.redirect(new URL("/login", req.url));
  }

  return NextResponse.next();
});

export const config = {
  // Exclude: Next.js internals, static files, AND PWA assets (sw.js, push-sw.js, manifest.json, icons/).
  // push-sw.js is imported by sw.js, also while signed out: a redirect to /login
  // would leave that worker without push handlers.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|sw\\.js|push-sw\\.js|manifest\\.json|icons/).*)",
  ],
};
