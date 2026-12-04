import { NextResponse } from "next/server";

import {
  createAdSpendEntry,
  deleteAdSpendEntry,
  listAdSpendOverlapping,
} from "@/lib/cs/ad-spend";
import { resolveCsViewer } from "@/lib/cs/confirmations";
import { cairoTodayYmd } from "@/lib/cs/order-window";
import { requireCsSession } from "@/lib/session-guards";

async function requireAnalyticsAccess() {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) {
    return { ok: false as const, status: 401 as const, message: "غير مصرح." };
  }
  const viewer = await resolveCsViewer(session.user.csAgentId);
  const allowed =
    viewer.isAdmin ||
    viewer.isSupervisor ||
    viewer.isAccounting ||
    Boolean(session.user.csIsAdmin) ||
    Boolean(session.user.csIsSupervisor);
  if (!allowed) {
    return { ok: false as const, status: 403 as const, message: "غير مصرح." };
  }
  return { ok: true as const, session, viewer };
}

export async function GET(request: Request) {
  try {
    const access = await requireAnalyticsAccess();
    if (!access.ok) return NextResponse.json({ message: access.message }, { status: access.status });

    const url = new URL(request.url);
    const from = url.searchParams.get("from") || cairoTodayYmd();
    const to = url.searchParams.get("to") || from;
    const entries = await listAdSpendOverlapping(from, to);
    const total = Math.round(entries.reduce((sum, row) => sum + row.amountEgp, 0) * 100) / 100;
    return NextResponse.json({ ok: true, dateFrom: from, dateTo: to, total, entries });
  } catch (error) {
    console.error("[ad-spend] GET failed", error instanceof Error ? error.message : error);
    return NextResponse.json({ message: "تعذر تحميل مصروف الدعاية." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const access = await requireAnalyticsAccess();
    if (!access.ok) return NextResponse.json({ message: access.message }, { status: access.status });

    const body = (await request.json().catch(() => ({}))) as {
      dateFrom?: string;
      dateTo?: string;
      amountEgp?: number;
      channel?: string;
      note?: string;
    };
    const created = await createAdSpendEntry({
      dateFrom: String(body.dateFrom || ""),
      dateTo: String(body.dateTo || ""),
      amountEgp: Number(body.amountEgp),
      channel: body.channel,
      note: body.note,
      createdBy: access.session.user.csAgentId,
    });
    if (!created.ok) return NextResponse.json({ message: created.message }, { status: 400 });
    return NextResponse.json({ ok: true, entry: created.entry });
  } catch (error) {
    console.error("[ad-spend] POST failed", error instanceof Error ? error.message : error);
    return NextResponse.json({ message: "تعذر حفظ مصروف الدعاية." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const access = await requireAnalyticsAccess();
    if (!access.ok) return NextResponse.json({ message: access.message }, { status: access.status });

    const url = new URL(request.url);
    const id = Number(url.searchParams.get("id") || 0);
    const deleted = await deleteAdSpendEntry(id);
    if (!deleted.ok) return NextResponse.json({ message: deleted.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[ad-spend] DELETE failed", error instanceof Error ? error.message : error);
    return NextResponse.json({ message: "تعذر حذف القيد." }, { status: 500 });
  }
}
