import { NextResponse } from "next/server";

import {
  getAgentProfileExtras,
  getMyDailyReport,
  listDailyReports,
  upsertDailyReport,
} from "@/lib/cs/daily-reports";
import { cairoTodayYmd } from "@/lib/cs/order-window";
import { resolveCsViewer } from "@/lib/cs/confirmations";
import { parseTaskStatusJson } from "@/lib/cs/staff-performance";
import { listAssignmentsForAgent, parseKpiJson } from "@/lib/cs/task-catalog";
import { requireCsSession } from "@/lib/session-guards";

export async function GET(request: Request) {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) {
    return NextResponse.json({ message: "غير مصرح." }, { status: 401 });
  }

  const url = new URL(request.url);
  const scope = url.searchParams.get("scope") || "mine";
  const reportDate = (url.searchParams.get("date") || cairoTodayYmd()).slice(0, 10);
  const dateFrom = url.searchParams.get("from")?.slice(0, 10) || undefined;
  const dateTo = url.searchParams.get("to")?.slice(0, 10) || undefined;

  const viewer = await resolveCsViewer(session.user.csAgentId);
  const canSeeTeam = viewer.isAdmin || viewer.isSupervisor || Boolean(session.user.csIsAdmin);

  if (scope === "team") {
    if (!canSeeTeam) {
      return NextResponse.json({ message: "غير مصرح بعرض تقارير الفريق." }, { status: 403 });
    }
    const reports = await listDailyReports({
      reportDate: dateFrom || dateTo ? undefined : reportDate,
      dateFrom,
      dateTo,
      limit: 300,
    });
    return NextResponse.json({ ok: true, today: cairoTodayYmd(), reports });
  }

  const [report, profile, assignedTasks] = await Promise.all([
    getMyDailyReport(session.user.csAgentId, reportDate),
    getAgentProfileExtras(session.user.csAgentId),
    listAssignmentsForAgent(session.user.csAgentId),
  ]);

  return NextResponse.json({
    ok: true,
    today: cairoTodayYmd(),
    report,
    profile,
    assignedTasks,
    kpiValues: parseKpiJson(report?.kpiJson),
    taskStatuses: parseTaskStatusJson(report?.taskStatusJson),
  });
}

export async function POST(request: Request) {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) {
    return NextResponse.json({ message: "غير مصرح." }, { status: 401 });
  }

  let body: {
    doneToday?: string;
    planTomorrow?: string;
    blockers?: string;
    department?: string;
    workLocation?: string;
    reportDate?: string;
    kpiValues?: Record<string, number>;
    taskStatuses?: Record<string, { status?: string; note?: string }>;
  } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ message: "طلب غير صالح." }, { status: 400 });
  }

  const result = await upsertDailyReport({
    agentId: session.user.csAgentId,
    reportDate: body.reportDate || cairoTodayYmd(),
    doneToday: String(body.doneToday || ""),
    planTomorrow: String(body.planTomorrow || ""),
    blockers: String(body.blockers || ""),
    department: body.department,
    workLocation: body.workLocation,
    kpiValues: body.kpiValues || null,
    taskStatuses: parseTaskStatusJson(JSON.stringify(body.taskStatuses || {})),
  });

  if (!result.ok) {
    return NextResponse.json({ message: result.message }, { status: 400 });
  }

  return NextResponse.json({ ok: true, report: result.report });
}
