import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  APP_SETTINGS_ID,
  MAX_ALLOWED_DOMAINS,
  SIGNUP_MODES,
  type AppSettingsRecord,
  getAppSettings,
  normalizeDomainList,
} from "@/lib/appSettings";
import { isEmailConfigured } from "@/lib/email";
import { audit, diffFields, sessionActor } from "@/lib/audit";
import { parseJson, z } from "@/lib/validation";

function serialize(s: AppSettingsRecord) {
  return {
    signupEnabled: s.signupEnabled,
    signupMode: s.signupMode,
    allowedDomains: s.allowedDomains,
    requireEmailVerification: s.requireEmailVerification,
    skipVerificationForAllowedDomains: s.skipVerificationForAllowedDomains,
    updatedAt: s.updatedAt.toISOString(),
    updatedBy: s.updatedBy,
    emailConfigured: isEmailConfigured(),
  };
}

/** GET /api/admin/app-settings — sign-up policy (admin only). */
export async function GET() {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!session.user.isAdmin) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    return NextResponse.json(serialize(await getAppSettings()));
  } catch (error) {
    console.error("GET app settings error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

const AppSettingsSchema = z
  .object({
    signupEnabled: z.boolean().optional(),
    signupMode: z.enum(SIGNUP_MODES).optional(),
    allowedDomains: z
      .array(z.string().max(253, "Domain is too long"))
      .max(MAX_ALLOWED_DOMAINS, `At most ${MAX_ALLOWED_DOMAINS} domains`)
      .optional(),
    requireEmailVerification: z.boolean().optional(),
    skipVerificationForAllowedDomains: z.boolean().optional(),
  })
  .strict();

/** PUT /api/admin/app-settings — partial update; returns the full settings. */
export async function PUT(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!session.user.isAdmin) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const parsed = await parseJson(req, AppSettingsSchema);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;

    let allowedDomains: string[] | undefined;
    if (body.allowedDomains) {
      const { domains, invalid } = normalizeDomainList(body.allowedDomains);
      if (invalid.length > 0) {
        return NextResponse.json(
          { error: `Invalid domain${invalid.length > 1 ? "s" : ""}: ${invalid.join(", ")}`, invalid },
          { status: 400 },
        );
      }
      allowedDomains = domains;
    }

    const before = await getAppSettings();
    const next = {
      signupEnabled: body.signupEnabled ?? before.signupEnabled,
      signupMode: body.signupMode ?? before.signupMode,
      allowedDomains: allowedDomains ?? before.allowedDomains,
      requireEmailVerification: body.requireEmailVerification ?? before.requireEmailVerification,
      skipVerificationForAllowedDomains:
        body.skipVerificationForAllowedDomains ?? before.skipVerificationForAllowedDomains,
    };

    if (next.signupEnabled && next.signupMode === "allowed_domains_only" && next.allowedDomains.length === 0) {
      return NextResponse.json(
        { error: "Add at least one allowed domain, or allow sign-up from any domain" },
        { status: 400 },
      );
    }

    const row = await prisma.appSettings.update({
      where: { id: APP_SETTINGS_ID },
      data: { ...next, updatedBy: session.user.id },
    });

    const changes = diffFields(
      {
        signupEnabled: before.signupEnabled,
        signupMode: before.signupMode,
        allowedDomains: before.allowedDomains,
        requireEmailVerification: before.requireEmailVerification,
        skipVerificationForAllowedDomains: before.skipVerificationForAllowedDomains,
      },
      next,
    );
    if (Object.keys(changes).length > 0) {
      await audit({
        actor: sessionActor(session),
        action: "settings.signup.update",
        targetUserId: null,
        entity: "AppSettings",
        entityId: APP_SETTINGS_ID,
        details: changes,
        req,
      });
    }

    return NextResponse.json(serialize({ ...row }));
  } catch (error) {
    console.error("PUT app settings error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
