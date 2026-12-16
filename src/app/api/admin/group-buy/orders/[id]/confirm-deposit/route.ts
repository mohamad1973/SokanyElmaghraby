import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { getPrismaClient, isDatabaseConfigured } from "@/lib/db";
import { GB_ORDER_STATUS } from "@/lib/group-buy/constants";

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

  const { id } = await context.params;
  const order = await prisma.gbGroupBuyOrder.findUnique({
    where: { id },
    include: { submission: true },
  });

  if (!order) {
    return NextResponse.json({ message: "الحجز غير موجود." }, { status: 404 });
  }

  if (order.status !== GB_ORDER_STATUS.PENDING_PAYMENT) {
    return NextResponse.json(
      { message: `الحجز بحالة ${order.status} — التأكيد للعربون المعلّق فقط.` },
      { status: 400 },
    );
  }

  const submission = order.submission;
  const remaining = submission.suggestedQuantity - submission.reservedQuantity;
  if (order.quantity > remaining) {
    return NextResponse.json(
      {
        message: `المتبقي في الحملة ${Math.max(0, remaining)} فقط — لا يمكن تأكيد كمية ${order.quantity}.`,
      },
      { status: 400 },
    );
  }

  await prisma.$transaction([
    prisma.gbGroupBuyOrder.update({
      where: { id },
      data: { status: GB_ORDER_STATUS.RESERVED_COD },
    }),
    prisma.gbProductSubmission.update({
      where: { id: order.submissionId },
      data: { reservedQuantity: { increment: order.quantity } },
    }),
  ]);

  return NextResponse.json({
    ok: true,
    message: "تم تأكيد استلام العربون وخصم الكمية من الحملة.",
  });
}
