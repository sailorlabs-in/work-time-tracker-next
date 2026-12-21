// Pure sign-up policy helpers (no DB / server-only imports so they can be
// unit-tested and reused). DB access lives in src/lib/appSettings.ts.

export const SIGNUP_MODES = ["any", "allowed_domains_only"] as const;
export type SignupMode = (typeof SIGNUP_MODES)[number];

export const MAX_ALLOWED_DOMAINS = 50;

export interface SignupPolicy {
  signupEnabled: boolean;
  signupMode: string; // SignupMode (stored as a plain string column)
  allowedDomains: string[];
  requireEmailVerification: boolean;
  skipVerificationForAllowedDomains: boolean;
}

export const DEFAULT_SIGNUP_POLICY: SignupPolicy = {
  signupEnabled: true,
  signupMode: "any",
  allowedDomains: [],
  requireEmailVerification: false,
  skipVerificationForAllowedDomains: true,
};

// Hostname-ish: labels of [a-z0-9-] (not starting/ending with "-"), at least
// one dot, TLD of 2+ letters. Punycode ("xn--") labels are fine.
const DOMAIN_RE = /^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

/** Lowercases, trims and strips a leading "@" (and "*." wildcard prefix). */
export function normalizeDomain(input: string): string {
  return input.trim().toLowerCase().replace(/^@+/, "").replace(/^\*\./, "").replace(/\.$/, "");
}

export function isValidDomain(domain: string): boolean {
  return DOMAIN_RE.test(domain);
}

/**
 * Normalizes + validates + de-duplicates a domain list (order preserved).
 * Returns the invalid inputs separately so callers can report them.
 */
export function normalizeDomainList(inputs: string[]): { domains: string[]; invalid: string[] } {
  const seen = new Set<string>();
  const domains: string[] = [];
  const invalid: string[] = [];
  for (const raw of inputs) {
    const d = normalizeDomain(raw);
    if (!d) continue;
    if (!isValidDomain(d)) {
      invalid.push(raw);
      continue;
    }
    if (!seen.has(d)) {
      seen.add(d);
      domains.push(d);
    }
  }
  return { domains, invalid };
}

/** Domain part of an email address (lowercased), or "" when there is none. */
export function emailDomain(email: string): string {
  const at = email.lastIndexOf("@");
  return at === -1 ? "" : normalizeDomain(email.slice(at + 1));
}

/** Exact (case-insensitive) domain match — subdomains are NOT included. */
export function isAllowedDomain(email: string, policy: Pick<SignupPolicy, "allowedDomains">): boolean {
  const domain = emailDomain(email);
  if (!domain) return false;
  return policy.allowedDomains.some((d) => normalizeDomain(d) === domain);
}

export type SignupDecision =
  | { allowed: true; needsVerification: boolean }
  | { allowed: false; reason: "closed" | "domain"; message: string };

/** Whether `email` may register under `policy`, and whether it must verify. */
export function evaluateSignup(email: string, policy: SignupPolicy): SignupDecision {
  if (!policy.signupEnabled) {
    return { allowed: false, reason: "closed", message: "Sign-up is currently closed" };
  }
  const inAllowed = isAllowedDomain(email, policy);
  if (policy.signupMode === "allowed_domains_only" && !inAllowed) {
    const list = policy.allowedDomains.join(", ");
    return {
      allowed: false,
      reason: "domain",
      message: list
        ? `Sign-up is limited to: ${list}`
        : "Sign-up is limited to approved email domains",
    };
  }
  const needsVerification =
    policy.requireEmailVerification && !(policy.skipVerificationForAllowedDomains && inAllowed);
  return { allowed: true, needsVerification };
}
