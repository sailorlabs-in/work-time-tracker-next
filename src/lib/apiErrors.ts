import { NextResponse } from "next/server";
import { type RateLimitResult, retryAfterSeconds } from "@/lib/rateLimit";

/** 429 JSON response with a Retry-After header. */
export function tooManyRequests(
  result: RateLimitResult,
  message = "Too many attempts. Please try again in a few minutes.",
): NextResponse {
  return NextResponse.json(
    { error: message, code: "rate_limited" },
    { status: 429, headers: { "Retry-After": String(retryAfterSeconds(result)) } },
  );
}

export function jsonError(status: number, error: string, extra?: Record<string, unknown>): NextResponse {
  return NextResponse.json({ error, ...extra }, { status });
}
