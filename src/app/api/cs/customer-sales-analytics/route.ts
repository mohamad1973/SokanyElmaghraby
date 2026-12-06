import { NextResponse } from "next/server";

import { resolveCsViewer } from "@/lib/cs/confirmations";
import { getCustomerSalesAnalytics } from "@/lib/cs/customer-sales-analytics";
import { requireCsSession } from "@/lib/session-guards";

export const maxDuration = 120;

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
    const report = await getCustomerSalesAnalytics({
      dateFrom: url.searchParams.get("from") || undefined,
      dateTo: url.searchParams.get("to") || undefined,
      outcome: url.searchParams.get("outcome") || undefined,
      valueBucket: url.searchParams.get("valueBucket") || undefined,
      governorate: url.searchParams.get("governorate") || undefined,
      area: url.searchParams.get("area") || undefined,
      cityId: url.searchParams.get("cityId") || undefined,
      districtId: url.searchParams.get("districtId") || undefined,
      carrier: url.searchParams.get("carrier") || undefined,
      payment: url.searchParams.get("payment") || undefined,
      part: url.searchParams.get("part") || undefined,
    });
    if (!report.ok) return NextResponse.json({ message: report.message }, { status: 503 });
    return NextResponse.json(report);
  } catch (error) {
    console.error("[customer-sales-analytics] GET failed", error instanceof Error ? error.message : error);
    return NextResponse.json({ message: "تعذر تحميل تحليلات العملاء والمبيعات." }, { status: 500 });
  }
}
