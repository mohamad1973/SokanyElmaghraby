import { NextResponse } from "next/server";

import { canAccessTemimaLedgerAccounts } from "@/lib/cs/agents";
import { resolveCsViewer } from "@/lib/cs/confirmations";
import { monaCourierBucketFromName } from "@/lib/cs/mona-courier";
import { saveTemimaShipping } from "@/lib/cs/temima-settlement";
import { listTemimaShippingValueRows } from "@/lib/cs/temima-shipping-value";
import { requireCsSession } from "@/lib/session-guards";

export const maxDuration = 60;

async function accessOrNull() {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) return null;
  const viewer = await resolveCsViewer(session.user.csAgentId);
  const canLedger = canAccessTemimaLedgerAccounts({
    isAdmin: viewer.isAdmin,
    isSupervisor: viewer.isSupervisor,
    isAccounting: viewer.isAccounting,
    csIsSupervisor: session.user.csIsSupervisor,
  });
  const isEid =
    Boolean(viewer.isMonaCourier) && monaCourierBucketFromName(String(viewer.agent?.name || "")) === "eid";
  if (!canLedger && !isEid) return null;
  return { session, viewer, isEid, canMark: Boolean(viewer.isAdmin) || isEid, canViewBalance: canLedger };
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
    canMark: access.canMark,
    canViewBalance: access.canViewBalance,
    rows: listed.rows,
  });
}

export async function POST(request: Request) {
  const access = await accessOrNull();
  if (!access) return NextResponse.json({ message: "غير مصرح." }, { status: 403 });
  if (!access.canMark) {
    return NextResponse.json({ message: "تعديل قيمة الشحن للأدمن وحساب عيد فقط." }, { status: 403 });
  }
  const body = (await request.json().catch(() => null)) as {
    confirmationId?: number;
    isLarge?: boolean;
    shippingCount?: unknown;
  } | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ message: "طلب غير صالح." }, { status: 400 });
  }
  if (body.isLarge !== undefined && typeof body.isLarge !== "boolean") {
    return NextResponse.json({ message: "طلب غير صالح." }, { status: 400 });
  }
  const saved = await saveTemimaShipping(
    Number(body.confirmationId),
    Object.prototype.hasOwnProperty.call(body, "shippingCount")
      ? { shippingCount: body.shippingCount ?? null, ...(body.isLarge !== undefined ? { isLarge: body.isLarge } : {}) }
      : { isLarge: Boolean(body.isLarge) },
    access.session.user.csAgentId,
  );
  if (!saved.ok) return NextResponse.json({ message: saved.message }, { status: 400 });
  return NextResponse.json({
    ok: true,
    isLarge: saved.isLarge,
    shippingCount: saved.shippingCount,
    fee: saved.fee,
    message:
      saved.shippingCount > 1
        ? `اتأكد شحن 75 × ${saved.shippingCount} = ${saved.fee}.`
        : `اتأكد شحن ${saved.fee}.`,
  });
}
