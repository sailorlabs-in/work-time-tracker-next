import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getUserProfile } from "@/lib/api-services";
import AdminClient from "./_components/AdminClient";
import { getAppName } from "@/lib/brand";
import { isAdminTab } from "./_components/types";

export const metadata = {
  title: `Admin Panel | ${getAppName()}`,
};

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const session = await auth();

  if (!session || !session.user) {
    redirect("/login");
  }

  if (!session.user.isAdmin) {
    redirect("/dashboard");
  }

  const userProfile = await getUserProfile(session.user.id);
  const { tab } = await searchParams;
  const requestedTab = Array.isArray(tab) ? tab[0] : tab;

  return (
    <main className="main-content admin-page">
      <AdminClient
        key={requestedTab ?? "default"}
        currentUserId={session.user.id} 
        timeFormat={userProfile?.timeFormat || "12h"}
        initialTab={isAdminTab(requestedTab) ? requestedTab : "timelogs"}
      />
    </main>
  );
}
