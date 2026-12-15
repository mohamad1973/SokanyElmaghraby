import { NextResponse } from "next/server";

import { isHomeConfirmOnlyAgent } from "@/lib/cs/home-confirm";
import { recordOrderActivity } from "@/lib/cs/order-activity";
import {
  clearWaybillPackages,
  extractOrderLines,
  listWaybillPackages,
  markWaybillPackagePrinted,
  reallocateWaybillPackageCodsFromLiveMoney,
  saveWaybillPackages,
} from "@/lib/cs/waybill-packages";
import { waybillOrSettlementCollectSplit } from "@/lib/cs/order-window";
import { getPrismaClient } from "@/lib/db";
import { requireCsSession } from "@/lib/session-guards";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: Context) {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) {
    return NextResponse.json({ message: "غير مصرح." }, { status: 401 });
  }
  if (await isHomeConfirmOnlyAgent(session.user.csAgentId)) {
    return NextResponse.json({ message: "غير مصرح لتأكيدات المنزل." }, { status: 403 });
  }
  const { id } = await context.params;
  const confirmationId = Number(id);
  if (!Number.isInteger(confirmationId)) {
    return NextResponse.json({ message: "معرف غير صالح." }, { status: 400 });
  }

  const prisma = getPrismaClient();
  const row = await prisma?.csOrderConfirmation.findUnique({
    where: { id: confirmationId },
    select: {
      customerSnapshot: true,
      depositAmount: true,
      depositPaid: true,
      depositApprovalStatus: true,
      orderTotalDelta: true,
      discountApprovalStatus: true,
      shippingCompany: true,
      status: true,
    } as never,
  });
  if (!row) return NextResponse.json({ message: "الأوردر غير موجود." }, { status: 404 });
  const typed = row as {
    customerSnapshot: unknown;
    depositAmount?: unknown;
    depositPaid?: boolean | null;
    depositApprovalStatus?: string | null;
    orderTotalDelta?: unknown;
    discountApprovalStatus?: string | null;
    shippingCompany: string | null;
    status: string;
  };
  const snap = (typed.customerSnapshot || {}) as Record<string, unknown>;
  const lines = extractOrderLines(snap);
  const split = waybillOrSettlementCollectSplit({
    customerSnapshot: snap,
    depositAmount: typed.depositAmount,
    depositPaid: typed.depositPaid,
    depositApprovalStatus: typed.depositApprovalStatus,
    orderTotalDelta: typed.orderTotalDelta,
    discountApprovalStatus: typed.discountApprovalStatus,
    keepCancelledValue: true,
    freshPaymentState: true,
  });
  let packages = await listWaybillPackages(confirmationId);
  if (packages.length >= 2) {
    try {
      await reallocateWaybillPackageCodsFromLiveMoney(confirmationId);
      packages = await listWaybillPackages(confirmationId);
    } catch (error) {
      console.error("[waybill-packages GET] package COD reallocate failed", error);
    }
  }
  return NextResponse.json({
    ok: true,
    lines,
    netCollect: split.net,
    deposit: Math.max(0, Math.round(Number(split.deposit || 0) * 100) / 100),
    packages,
    shippingCompany: typed.shippingCompany,
    status: typed.status,
  });
}

export async function POST(request: Request, context: Context) {
  const session = await requireCsSession();
  if (!session?.user.csAgentId) {
    return NextResponse.json({ message: "غير مصرح." }, { status: 401 });
  }
  if (await isHomeConfirmOnlyAgent(session.user.csAgentId)) {
    return NextResponse.json({ message: "غير مصرح لتأكيدات المنزل." }, { status: 403 });
  }
  const { id } = await context.params;
  const confirmationId = Number(id);
  if (!Number.isInteger(confirmationId)) {
    return NextResponse.json({ message: "معرف غير صالح." }, { status: 400 });
  }

  const body = (await request.json().catch(() => null)) as {
    action?: string;
    packageIndex?: number;
    depositPackageIndex?: number;
    packages?: Array<{
      allocations?: Array<{ lineIndex?: number; quantity?: number }>;
      lineIndexes?: number[];
    }>;
  } | null;

  if (body?.action === "clear") {
    const cleared = await clearWaybillPackages(confirmationId);
    if (!cleared.ok) {
      return NextResponse.json(
        { message: cleared.message, remaining: "remaining" in cleared ? cleared.remaining : [] },
        { status: 400 },
      );
    }
    return NextResponse.json(cleared);
  }

  if (body?.action === "markPrinted") {
    const packageIndex = Number(body.packageIndex);
    if (!Number.isInteger(packageIndex) || packageIndex <= 0) {
      return NextResponse.json({ message: "رقم الحزمة غير صالح." }, { status: 400 });
    }
    const marked = await markWaybillPackagePrinted({ confirmationId, packageIndex });
    if (!marked.ok) return NextResponse.json({ message: marked.message }, { status: 400 });
    const actorName = String(session.user.name || "").trim();
    try {
      await recordOrderActivity({
        confirmationId,
        actorAgentId: session.user.csAgentId,
        action: "other",
        detail: actorName
          ? `طباعة بوليصة بوسطة · جزء ${packageIndex} · ${actorName}`
          : `طباعة بوليصة بوسطة · جزء ${packageIndex}`,
        trackingNumber: marked.package?.tracking || null,
      });
    } catch (error) {
      console.error("[cs] package print activity failed", error);
    }
    return NextResponse.json(marked);
  }

  const packages = Array.isArray(body?.packages)
    ? body!.packages.map((pkg) => ({
        allocations: Array.isArray(pkg.allocations)
          ? pkg.allocations.map((row) => ({
              lineIndex: Number(row.lineIndex),
              quantity: Number(row.quantity),
            }))
          : undefined,
        lineIndexes: Array.isArray(pkg.lineIndexes) ? pkg.lineIndexes.map(Number) : undefined,
      }))
    : [];
  const depositPackageIndex =
    body?.depositPackageIndex == null ? undefined : Number(body.depositPackageIndex);
  const saved = await saveWaybillPackages({
    confirmationId,
    packages,
    depositPackageIndex: Number.isInteger(depositPackageIndex) ? depositPackageIndex : undefined,
  });
  if (!saved.ok) return NextResponse.json({ message: saved.message }, { status: 400 });
  return NextResponse.json(saved);
}
