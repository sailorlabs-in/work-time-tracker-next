import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { WeekendPolicyInputSchema } from "@/lib/api-services";
import { parseJson } from "@/lib/validation";
import { audit, diffFields, sessionActor } from "@/lib/audit";

// GET — Retrieve user's custom weekend policy
export async function GET() {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const policy = await prisma.userWeekendPolicy.findUnique({
      where: { userId: session.user.id },
    });

    return NextResponse.json(policy);
  } catch (error) {
    console.error("GET user weekend policy error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

// PUT — Upsert user's custom weekend policy
export async function PUT(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const parsed = await parseJson(req, WeekendPolicyInputSchema);
    if (!parsed.ok) return parsed.response;
    const { sundayOff, saturdayRule, customSaturdays } = parsed.data;

    const before = await prisma.userWeekendPolicy.findUnique({
      where: { userId: session.user.id },
      select: { sundayOff: true, saturdayRule: true, customSaturdays: true },
    });

    const policy = await prisma.userWeekendPolicy.upsert({
      where: { userId: session.user.id },
      update: {
        sundayOff: sundayOff !== undefined ? sundayOff : true,
        saturdayRule: saturdayRule || "alternate_135",
        customSaturdays: customSaturdays !== undefined ? customSaturdays : [],
      },
      create: {
        userId: session.user.id,
        sundayOff: sundayOff ?? true,
        saturdayRule: saturdayRule || "alternate_135",
        customSaturdays: customSaturdays || [],
      },
    });

    const after = {
      sundayOff: policy.sundayOff,
      saturdayRule: policy.saturdayRule,
      customSaturdays: policy.customSaturdays,
    };
    const changes = before ? diffFields(before, after) : after;
    if (Object.keys(changes).length > 0) {
      await audit({
        actor: sessionActor(session),
        action: "user_weekend_policy.update",
        entity: "UserWeekendPolicy",
        entityId: policy.id,
        details: changes,
        req,
      });
    }

    return NextResponse.json(policy);
  } catch (error) {
    console.error("PUT user weekend policy error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
