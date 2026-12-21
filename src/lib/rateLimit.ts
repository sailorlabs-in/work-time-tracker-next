// Simple in-memory sliding-window rate limiter.
//
// NOTE: state lives in this process only. The app is deployed as a single
// standalone container, so this is sufficient; if it is ever scaled to more
// than one instance (or to serverless), move this to a shared store (Redis).

type Bucket = number[]; // attempt timestamps (ms), oldest first

const buckets = new Map<string, Bucket>();
const MAX_KEYS = 10_000;

export interface RateLimitOptions {
  limit: number;
  windowMs: number;
}

export interface RateLimitResult {
  ok: boolean;
  remaining: number;
  /** ms until the next attempt is allowed (0 when ok). */
  retryAfterMs: number;
}

function prune(now: number, windowMs: number) {
  for (const [key, bucket] of buckets) {
    const fresh = bucket.filter((t) => now - t < windowMs);
    if (fresh.length === 0) buckets.delete(key);
    else buckets.set(key, fresh);
  }
}

/** Records an attempt for `key` and reports whether it is within the limit. */
export function rateLimit(key: string, { limit, windowMs }: RateLimitOptions): RateLimitResult {
  const now = Date.now();
  if (buckets.size > MAX_KEYS) prune(now, windowMs);

  const bucket = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);

  if (bucket.length >= limit) {
    buckets.set(key, bucket);
    return { ok: false, remaining: 0, retryAfterMs: Math.max(0, windowMs - (now - bucket[0])) };
  }

  bucket.push(now);
  buckets.set(key, bucket);
  return { ok: true, remaining: limit - bucket.length, retryAfterMs: 0 };
}

/** Forget all attempts for `key` (e.g. after a successful login). */
export function resetRateLimit(key: string): void {
  buckets.delete(key);
}

/** Give back the most recent attempt for `key` (e.g. a login that succeeded). */
export function refundRateLimit(key: string): void {
  const bucket = buckets.get(key);
  if (!bucket || bucket.length === 0) return;
  bucket.pop();
  if (bucket.length === 0) buckets.delete(key);
}

/** Best-effort client IP: first X-Forwarded-For entry, then X-Real-IP. */
export function getClientIp(headers: Headers | null | undefined): string {
  if (!headers) return "unknown";
  const xff = headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  return headers.get("x-real-ip")?.trim() || "unknown";
}

export const AUTH_RATE_LIMIT: RateLimitOptions = { limit: 10, windowMs: 15 * 60 * 1000 };
/** Looser per-IP cap so one IP can't spray many different emails. */
export const AUTH_IP_RATE_LIMIT: RateLimitOptions = { limit: 50, windowMs: 15 * 60 * 1000 };

/** Seconds for a Retry-After header (at least 1). */
export function retryAfterSeconds(result: RateLimitResult): number {
  return Math.max(1, Math.ceil(result.retryAfterMs / 1000));
}

/** Stricter limit for endpoints that send email (resend / forgot password). */
export const EMAIL_SEND_RATE_LIMIT: RateLimitOptions = { limit: 3, windowMs: 15 * 60 * 1000 };
/** Per-IP cap for the email-sending endpoints across different addresses. */
export const EMAIL_SEND_IP_RATE_LIMIT: RateLimitOptions = { limit: 20, windowMs: 15 * 60 * 1000 };
