import { NextResponse } from "next/server";

import { resolveWalletActor } from "@/lib/customer-wallet";
import { getPrismaClient, isDatabaseConfigured } from "@/lib/db";
import { confirmGroupBuyDeposit } from "@/lib/group-buy/confirm-deposit";
import { GB_ORDER_STATUS } from "@/lib/group-buy/constants";
import { ensureBuyerWalletSchema } from "@/lib/group-buy/ensure-buyer-wallet";
import { refundSpendForOrder, spendAvailableForOrder } from "@/lib/group-buy/wallet";

export async function POST(request: Request) {
  const session = await resolveWalletActor();
  if (!session?.userId) {
    return NextResponse.json({ message: "أكد رقم الواتساب أولاً." }, { status: 401 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ message: "DATABASE_URL غير مضبوط." }, { status: 503 });
  }

  const prisma = getPrismaClient();
  if (!prisma) {
    return NextResponse.json({ message: "تعذر الاتصال بقاعدة البيانات." }, { status: 503 });
  }

  const payload = (await request.json().catch(() => null)) as { orderId?: string } | null;
  const orderId = String(payload?.orderId || "").trim();
  if (!orderId) {
    return NextResponse.json({ message: "رقم الحجز مطلوب." }, { status: 400 });
  }

  try {
    await ensureBuyerWalletSchema();
    const order = await prisma.gbGroupBuyOrder.findUnique({ where: { id: orderId } });
    if (!order || order.buyerId !== session.userId) {
      return NextResponse.json({ message: "الحجز غير موجود." }, { status: 404 });
    }
    if (order.status !== GB_ORDER_STATUS.PENDING_PAYMENT) {
      return NextResponse.json({ message: "هذا الحجز لم يعد بانتظار الدفع." }, { status: 400 });
    }
    if (!order.otpVerifiedAt) {
      return NextResponse.json({ message: "أكد رقم الواتساب قبل الدفع." }, { status: 403 });
    }

    await spendAvailableForOrder(order.id);
    const confirmed = await confirmGroupBuyDeposit(order.id);
    if (!confirmed.ok) {
      await refundSpendForOrder(order.id);
      return NextResponse.json({ message: confirmed.message }, { status: confirmed.status });
    }

    return NextResponse.json({
      ok: true,
      message: "تم دفع العربون من الوالت وتأكيد الحجز.",
      toolianoOrderId: confirmed.toolianoOrderId,
      orderNumber: confirmed.orderNumber,
    });
  } catch (error) {
    try {
      await refundSpendForOrder(orderId);
    } catch {
      // keep original error
    }
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "تعذر الدفع من الوالت." },
      { status: 400 },
    );
  }
}
