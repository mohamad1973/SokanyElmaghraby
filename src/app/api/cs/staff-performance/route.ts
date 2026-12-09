import { NextResponse } from "next/server";

import { resolveCsViewer } from "@/lib/cs/confirmations";
import { reviewDailyReport } from "@/lib/cs/daily-reports";
import { cairoTodayYmd } from "@/lib/cs/order-window";
import {
  currentPeriodYm,
  decideIncentiveLedger,
  ensureStaffPerformanceTables,
  listDailyPerformanceBoard,
  listMonthlyIncentiveBoard,
  upsertIncentiveProposal,
} from "@/lib/cs/staff-performance";
import { requireCsSession } from "@/lib/session-guards";

export async function GET(request: Request) {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) {
    return NextResponse.json({ message: "غير مصرح." }, { status: 401 });
  }
  const viewer = await resolveCsViewer(session.user.csAgentId);
  const can = viewer.isAdmin || viewer.isSupervisor || Boolean(session.user.csIsAdmin);
  if (!can) return NextResponse.json({ message: "غير مصرح." }, { status: 403 });

  await ensureStaffPerformanceTables();
  const url = new URL(request.url);
  const scope = url.searchParams.get("scope") || "daily";
  const date = (url.searchParams.get("date") || cairoTodayYmd()).slice(0, 10);
  const periodYm = (url.searchParams.get("period") || currentPeriodYm(date)).slice(0, 7);

  if (scope === "monthly") {
    const rows = await listMonthlyIncentiveBoard(periodYm);
    return NextResponse.json({ ok: true, periodYm, rows });
  }

  const board = await listDailyPerformanceBoard(date);
  return NextResponse.json({
    ok: true,
    date,
    dayOrderCount: board.dayOrderCount,
    loadBand: board.loadBand,
    loadLabel: board.loadLabel,
    rows: board.rows,
  });
}

export async function POST(request: Request) {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) {
    return NextResponse.json({ message: "غير مصرح." }, { status: 401 });
  }
  const viewer = await resolveCsViewer(session.user.csAgentId);
  const isAdmin = viewer.isAdmin || Boolean(session.user.csIsAdmin);
  const isSupervisor = viewer.isSupervisor || Boolean(session.user.csIsSupervisor);
  if (!isAdmin && !isSupervisor) {
    return NextResponse.json({ message: "غير مصرح." }, { status: 403 });
  }

  let body: {
    action?: string;
    reportId?: number;
    qualityScore?: number;
    qualityNote?: string;
    agentId?: number;
    periodYm?: string;
    completionPct?: number | null;
    avgQuality?: number | null;
    suggestedAmountEgp?: number;
    approvedAmountEgp?: number | null;
    status?: "approved" | "rejected" | "adjusted";
    note?: string;
  } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ message: "طلب غير صالح." }, { status: 400 });
  }

  const action = String(body.action || "");

  if (action === "review") {
    const result = await reviewDailyReport({
      reportId: Number(body.reportId),
      reviewerAgentId: session.user.csAgentId,
      qualityScore: Number(body.qualityScore),
      qualityNote: body.qualityNote,
    });
    if (!result.ok) return NextResponse.json({ message: result.message }, { status: 400 });
    return NextResponse.json({ ok: true, report: result.report });
  }

  if (action === "propose") {
    const result = await upsertIncentiveProposal({
      agentId: Number(body.agentId),
      periodYm: String(body.periodYm || currentPeriodYm()),
      completionPct: body.completionPct ?? null,
      avgQuality: body.avgQuality ?? null,
      suggestedAmountEgp: Number(body.suggestedAmountEgp) || 0,
      note: body.note,
    });
    if (!result.ok) return NextResponse.json({ message: result.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  if (action === "decide") {
    if (!isAdmin) {
      return NextResponse.json({ message: "اعتماد الحوافز للأدمن فقط." }, { status: 403 });
    }
    const status = body.status;
    if (status !== "approved" && status !== "rejected" && status !== "adjusted") {
      return NextResponse.json({ message: "حالة الاعتماد غير صالحة." }, { status: 400 });
    }
    const result = await decideIncentiveLedger({
      agentId: Number(body.agentId),
      periodYm: String(body.periodYm || currentPeriodYm()),
      decidedByAgentId: session.user.csAgentId,
      status,
      approvedAmountEgp: body.approvedAmountEgp,
      note: body.note,
    });
    if (!result.ok) return NextResponse.json({ message: result.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ message: "إجراء غير معروف." }, { status: 400 });
}
