import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { getPrismaClient, isDatabaseConfigured } from "@/lib/db";
import { GB_ORDER_STATUS } from "@/lib/group-buy/constants";
import { ensureBuyerWalletSchema } from "@/lib/group-buy/ensure-buyer-wallet";
import { refundSpendForOrder } from "@/lib/group-buy/wallet";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getServerSession(authOptions);
  if (!session?.user || session.user.role !== "admin") {
    return NextResponse.json({ message: "غير مصرح." }, { status: 401 });
  }

  if (!isDatabaseConfigured()) {
    return NextResponse.json({ message: "DATABASE_URL غير مضبوط." }, { status: 503 });
  }

  const prisma = getPrismaClient();
  if (!prisma) {
    return NextResponse.json({ message: "تعذر الاتصال بقاعدة البيانات." }, { status: 503 });
  }

  try {
    await ensureBuyerWalletSchema();
  } catch (error) {
    console.error("[group-buy/cancel] ensure wallet failed", error);
  }

  const { id } = await context.params;
  const order = await prisma.gbGroupBuyOrder.findUnique({ where: { id } });

  if (!order) {
    return NextResponse.json({ message: "الحجز غير موجود." }, { status: 404 });
  }

  if (order.status !== GB_ORDER_STATUS.PENDING_PAYMENT) {
    return NextResponse.json(
      { message: "يمكن إلغاء الحجوزات المعلّقة (بانتظار العربون) فقط من هنا." },
      { status: 400 },
    );
  }

  await prisma.gbGroupBuyOrder.update({
    where: { id },
    data: { status: GB_ORDER_STATUS.CANCELLED },
  });

  try {
    await refundSpendForOrder(id);
  } catch (error) {
    console.error("[group-buy/cancel] wallet refund failed", error);
  }

  return NextResponse.json({
    ok: true,
    message: "تم إلغاء الحجز دون خصم كمية.",
  });
}
