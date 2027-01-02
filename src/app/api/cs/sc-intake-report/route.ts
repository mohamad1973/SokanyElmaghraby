import { NextResponse } from "next/server";

import { resolveCsViewer } from "@/lib/cs/confirmations";
import { getScIntakeReport } from "@/lib/cs/sc-intake-report";
import { requireCsSession } from "@/lib/session-guards";

export async function GET(request: Request) {
  try {
    const session = await requireCsSession();
    if (!session?.user.csAgentId) {
      return NextResponse.json({ message: "غير مصرح." }, { status: 401 });
    }
    const viewer = await resolveCsViewer(session.user.csAgentId);
    const allowed =
      viewer.isAdmin ||
      viewer.isSupervisor ||
      viewer.isScManager ||
      Boolean(session.user.csIsAdmin) ||
      Boolean(session.user.csIsSupervisor);
    if (!allowed) {
      return NextResponse.json({ message: "غير مصرح." }, { status: 403 });
    }

    const url = new URL(request.url);
    const report = await getScIntakeReport({
      dateFrom: url.searchParams.get("from") || undefined,
      dateTo: url.searchParams.get("to") || undefined,
      status: url.searchParams.get("status") || undefined,
      q: url.searchParams.get("q") || undefined,
      productName: url.searchParams.get("productName") || undefined,
      productCode: url.searchParams.get("productCode") || undefined,
      allDates: url.searchParams.get("allDates") === "1",
    });
    if (!report.ok) return NextResponse.json({ message: report.message }, { status: 503 });
    return NextResponse.json(report);
  } catch (error) {
    console.error("[sc-intake-report] GET failed", error instanceof Error ? error.message : error);
    return NextResponse.json({ message: "تعذر تحميل تقرير تكت الاستقبال." }, { status: 500 });
  }
}
