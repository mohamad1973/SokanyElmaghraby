import { NextResponse } from "next/server";

import { resolveCsViewer } from "@/lib/cs/confirmations";
import {
  listScCashPayouts,
  markScCashPayoutPaid,
  saveScCashRefundCodes,
} from "@/lib/cs/sc-cash-payout";
import { requireCsSession } from "@/lib/session-guards";

async function gate() {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) return null;
  const viewer = await resolveCsViewer(session.user.csAgentId);
  const allowed = Boolean(viewer.isAdmin || viewer.isSupervisor || viewer.isAccounting);
  if (!allowed) return null;
  return { agentId: session.user.csAgentId, viewer };
}

export async function GET(request: Request) {
  const ctx = await gate();
  if (!ctx) return NextResponse.json({ message: "غير مصرح." }, { status: 403 });
  const url = new URL(request.url);
  const statusRaw = url.searchParams.get("status") || "pending";
  const status = statusRaw === "paid" || statusRaw === "all" ? statusRaw : "pending";
  const from = url.searchParams.get("from") || "";
  const to = url.searchParams.get("to") || "";
  const listed = await listScCashPayouts({ status, from, to });
  if (!listed.ok) return NextResponse.json({ message: listed.message }, { status: 500 });
  return NextResponse.json({
    ok: true,
    status: listed.status,
    from: listed.from,
    to: listed.to,
    count: listed.rows.length,
    rows: listed.rows,
  });
}

export async function POST(request: Request) {
  const ctx = await gate();
  if (!ctx) return NextResponse.json({ message: "غير مصرح." }, { status: 403 });
  let body: {
    action?: string;
    ticketId?: number;
    returnNumber?: string;
    customerCode?: string;
  } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ message: "طلب غير صالح." }, { status: 400 });
  }
  if (body.action === "save-codes") {
    const saved = await saveScCashRefundCodes(ctx.agentId, {
      ticketId: Number(body.ticketId),
      returnNumber: body.returnNumber,
      customerCode: body.customerCode,
    });
    if (!saved.ok) return NextResponse.json({ message: saved.message }, { status: 400 });
    return NextResponse.json({
      ok: true,
      returnNumber: saved.returnNumber,
      customerCode: saved.customerCode,
    });
  }
  if (body.action !== "mark-paid") {
    return NextResponse.json({ message: "طلب ناقص." }, { status: 400 });
  }
  const saved = await markScCashPayoutPaid(ctx.agentId, Number(body.ticketId));
  if (!saved.ok) return NextResponse.json({ message: saved.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
