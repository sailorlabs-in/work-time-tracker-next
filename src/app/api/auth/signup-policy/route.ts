import { NextResponse } from "next/server";
import { getAppSettings } from "@/lib/appSettings";

export const dynamic = "force-dynamic";

/** GET /api/auth/signup-policy — public view of the sign-up rules for /register. */
export async function GET() {
  try {
    const s = await getAppSettings();
    const domainsOnly = s.signupMode === "allowed_domains_only";
    return NextResponse.json(
      {
        signupEnabled: s.signupEnabled,
        signupMode: s.signupMode,
        allowedDomains: domainsOnly ? s.allowedDomains : [],
        verificationRequired: s.requireEmailVerification,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("GET signup policy error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
