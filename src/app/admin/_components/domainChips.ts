// Pure helpers for the allowed-domains chip input (unit-tested).
import { MAX_ALLOWED_DOMAINS, isValidDomain, normalizeDomain } from "@/lib/signupPolicy";

/** Splits typed / pasted text into raw domain candidates (comma, semicolon, whitespace). */
export function splitDomainInput(raw: string): string[] {
  return raw
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export interface AddDomainsResult {
  /** The new chip list (existing + valid, de-duplicated, order kept). */
  domains: string[];
  /** Raw inputs that aren't valid domains. */
  invalid: string[];
  /** Inputs already in the list. */
  duplicates: string[];
  /** Inputs dropped because the list is full. */
  overflow: string[];
}

/**
 * Adds the domains found in `raw` to `existing`. Inputs are normalized the
 * same way the server does ("@Example.COM" → "example.com", "*.a.com" → "a.com").
 */
export function addDomains(existing: string[], raw: string, max = MAX_ALLOWED_DOMAINS): AddDomainsResult {
  const domains = [...existing];
  const seen = new Set(existing.map(normalizeDomain));
  const invalid: string[] = [];
  const duplicates: string[] = [];
  const overflow: string[] = [];
  for (const input of splitDomainInput(raw)) {
    const d = normalizeDomain(input);
    if (!d) continue;
    if (!isValidDomain(d)) {
      invalid.push(input);
      continue;
    }
    if (seen.has(d)) {
      duplicates.push(d);
      continue;
    }
    if (domains.length >= max) {
      overflow.push(d);
      continue;
    }
    seen.add(d);
    domains.push(d);
  }
  return { domains, invalid, duplicates, overflow };
}

/** Same members, same order. */
export function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}
