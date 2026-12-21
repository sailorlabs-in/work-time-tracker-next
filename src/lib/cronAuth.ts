import { createHash, timingSafeEqual } from "crypto";

/** Constant-time string comparison (hashes first so lengths always match). */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

/**
 * Checks the CRON_SECRET for scheduler-triggered routes.
 * Preferred: `Authorization: Bearer <CRON_SECRET>`.
 * `allowQuerySecret` keeps the legacy `?secret=` form working (logs a
 * deprecation warning) — secrets in URLs end up in access logs.
 */
export function isCronAuthorized(
  req: Request,
  { allowQuerySecret = false, route = "cron" }: { allowQuerySecret?: boolean; route?: string } = {},
): boolean {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) return false;

  const authHeader = req.headers.get("authorization");
  if (authHeader && authHeader.startsWith("Bearer ")) {
    if (safeEqual(authHeader.slice(7), cronSecret)) return true;
  }

  if (allowQuerySecret) {
    const querySecret = new URL(req.url).searchParams.get("secret");
    if (querySecret && safeEqual(querySecret, cronSecret)) {
      console.warn(
        `[${route}] DEPRECATED: ?secret= query auth used; send "Authorization: Bearer <CRON_SECRET>" instead.`,
      );
      return true;
    }
  }

  return false;
}
