import { NextResponse } from "next/server";

import { resolveCsViewer } from "@/lib/cs/confirmations";
import { getCustomerReturnsReport } from "@/lib/cs/customer-returns-report";
import { requireCsSession } from "@/lib/session-guards";

export const maxDuration = 60;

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
      viewer.isAccounting ||
      Boolean(session.user.csIsAdmin) ||
      Boolean(session.user.csIsSupervisor);
    if (!allowed) {
      return NextResponse.json({ message: "غير مصرح." }, { status: 403 });
    }

    const url = new URL(request.url);
    const from = url.searchParams.get("from") || undefined;
    const to = url.searchParams.get("to") || undefined;
    const kind = url.searchParams.get("kind") || undefined;
    const source = url.searchParams.get("source") || undefined;
    const q = url.searchParams.get("q") || undefined;
    const report = await getCustomerReturnsReport({ dateFrom: from, dateTo: to, kind, source, q });
    if (!report.ok) return NextResponse.json({ message: report.message }, { status: 503 });
    return NextResponse.json(report);
  } catch (error) {
    console.error("[customer-returns-report] GET failed", error instanceof Error ? error.message : error);
    return NextResponse.json({ message: "تعذر تحميل تقرير الاسترجاع والاستبدال." }, { status: 500 });
  }
}
