import { redirect } from "next/navigation";

import { ensureCsTables } from "@/lib/cs/agents";
import { ensureDailyReportTables } from "@/lib/cs/daily-reports";
import { getJobProfile, isJobProfileComplete, ensureJobProfileTables } from "@/lib/cs/job-profile";
import { resolveCsViewer } from "@/lib/cs/confirmations";
import { requireCsSession } from "@/lib/session-guards";

import { DailyReportClient } from "./daily-report-client";

export default async function DailyReportPage() {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) redirect("/cs/login");

  await ensureCsTables();
  await ensureDailyReportTables();
  await ensureJobProfileTables();

  const viewer = await resolveCsViewer(session.user.csAgentId);
  const canSeeTeam = viewer.isAdmin || viewer.isSupervisor || Boolean(session.user.csIsAdmin);

  if (!canSeeTeam) {
    const profile = await getJobProfile(session.user.csAgentId);
    if (!isJobProfileComplete(profile)) {
      redirect("/cs/my-tasks?need=tasks");
    }
  }

  return (
    <DailyReportClient
      canSeeTeam={canSeeTeam}
      agentName={session.user.name?.trim() || "موظف"}
    />
  );
}
