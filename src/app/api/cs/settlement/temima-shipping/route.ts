import { NextResponse } from "next/server";

import { isShippingRole } from "@/lib/cs/agents";
import { resolveCsViewer } from "@/lib/cs/confirmations";
import { monaCourierBucketFromName } from "@/lib/cs/mona-courier";
import { markTemimaLarge } from "@/lib/cs/temima-settlement";
import { listTemimaShippingValueRows } from "@/lib/cs/temima-shipping-value";
import { requireCsSession } from "@/lib/session-guards";

export const maxDuration = 60;

async function accessOrNull() {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) return null;
  const viewer = await resolveCsViewer(session.user.csAgentId);
  const shipping =
    viewer.isAdmin || viewer.isShipping || isShippingRole(viewer.role) || isShippingRole(session.user.csRole);
  const follow = viewer.isSupervisor || viewer.isAdmin || Boolean(session.user.csIsSupervisor);
  const isEid =
    Boolean(viewer.isMonaCourier) && monaCourierBucketFromName(String(viewer.agent?.name || "")) === "eid";
  if (!shipping && !follow && !isEid) return null;
  return { session, viewer, isEid, canViewBalance: shipping || follow };
}

export async function GET(request: Request) {
  const access = await accessOrNull();
  if (!access) return NextResponse.json({ message: "غير مصرح." }, { status: 403 });
  const url = new URL(request.url);
  const listed = await listTemimaShippingValueRows({
    from: url.searchParams.get("from"),
    to: url.searchParams.get("to"),
  });
  if (!listed.ok) return NextResponse.json({ message: listed.message }, { status: 503 });
  return NextResponse.json({
    ok: true,
    canMark: access.isEid,
    canViewBalance: access.canViewBalance,
    rows: listed.rows,
  });
}

export async function POST(request: Request) {
  const access = await accessOrNull();
  if (!access) return NextResponse.json({ message: "غير مصرح." }, { status: 403 });
  if (!access.isEid) {
    return NextResponse.json({ message: "تأكيد نوع الشحن لحساب عيد فقط." }, { status: 403 });
  }
  const body = (await request.json().catch(() => null)) as {
    confirmationId?: number;
    isLarge?: boolean;
  } | null;
  const saved = await markTemimaLarge(Number(body?.confirmationId), Boolean(body?.isLarge));
  if (!saved.ok) return NextResponse.json({ message: saved.message }, { status: 400 });
  return NextResponse.json({
    ok: true,
    isLarge: saved.isLarge,
    message: saved.isLarge ? "اتأكد شحن 100." : "اتأكد شحن 75.",
  });
}
