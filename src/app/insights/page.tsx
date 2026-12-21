import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getUserProfile } from "@/lib/api-services";
import { getAppName } from "@/lib/brand";
import InsightsClient from "./_components/InsightsClient";

export const metadata = {
  title: `Insights | ${getAppName()}`,
  description: "Explore your work hours, weekly trends, overtime, and start/end times.",
};

export default async function InsightsPage() {
  const session = await auth();
  if (!session?.user?.id) {
    redirect("/login");
  }

  const profile = await getUserProfile(session.user.id);

  return (
    <main className="main-content insights-page">
      <InsightsClient timeFormat={profile?.timeFormat || "12h"} />
    </main>
  );
}
