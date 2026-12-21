import "server-only";
import { prisma } from "@/lib/db";
import type { SignupPolicy } from "@/lib/signupPolicy";

export {
  DEFAULT_SIGNUP_POLICY,
  MAX_ALLOWED_DOMAINS,
  SIGNUP_MODES,
  emailDomain,
  evaluateSignup,
  isAllowedDomain,
  isValidDomain,
  normalizeDomain,
  normalizeDomainList,
} from "@/lib/signupPolicy";
export type { SignupDecision, SignupMode, SignupPolicy } from "@/lib/signupPolicy";

export const APP_SETTINGS_ID = "global";

export interface AppSettingsRecord extends SignupPolicy {
  updatedAt: Date;
  updatedBy: string | null;
}

/** The global settings row, created with defaults on first read. */
export async function getAppSettings(): Promise<AppSettingsRecord> {
  const row = await prisma.appSettings.upsert({
    where: { id: APP_SETTINGS_ID },
    update: {},
    create: { id: APP_SETTINGS_ID },
  });
  return {
    signupEnabled: row.signupEnabled,
    signupMode: row.signupMode,
    allowedDomains: row.allowedDomains,
    requireEmailVerification: row.requireEmailVerification,
    skipVerificationForAllowedDomains: row.skipVerificationForAllowedDomains,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy,
  };
}
