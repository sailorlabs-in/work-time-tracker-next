import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getAppName } from "@/lib/brand";
import LeaveClient from "./_components/LeaveClient";

export const metadata = {
  title: `Leave | ${getAppName()}`,
  description: "Request time off and track the status of your leave requests.",
};

export default async function LeavePage() {
  const session = await auth();
  if (!session?.user) {
    redirect("/login");
  }

  return (
    <main className="main-content leave-page">
      <LeaveClient />
    </main>
  );
}
