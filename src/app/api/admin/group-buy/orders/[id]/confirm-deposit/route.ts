import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { getPrismaClient, isDatabaseConfigured } from "@/lib/db";
import { GB_ORDER_STATUS } from "@/lib/group-buy/constants";
import { ensureGbOrderShippingColumns } from "@/lib/group-buy/ensure-order-shipping";
import { createToolianoOrder } from "@/lib/tooliano-orders";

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
    await ensureGbOrderShippingColumns();
  } catch (error) {
    console.error("[confirm-deposit] ensure shipping columns failed", error);
  }

  const { id } = await context.params;
  const order = await prisma.gbGroupBuyOrder.findUnique({
    where: { id },
    include: { submission: true, buyer: true },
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

  if (order.toolianoOrderId) {
    return NextResponse.json(
      { message: "تم إنشاء طلب أدمن لهذا الحجز مسبقًا.", toolianoOrderId: order.toolianoOrderId },
      { status: 400 },
    );
  }

  const customerName = String(order.customerName || order.buyer.phone || "").trim();
  const phone = String(order.phone || order.buyer.phone || "").trim();
  const governorate = String(order.governorate || "").trim();
  const area = String(order.area || "").trim();
  const address = String(order.address || "").trim();

  if (!customerName || !phone || !governorate || !area || !address) {
    return NextResponse.json(
      {
        message:
          "بيانات الشحن ناقصة على هذا الحجز (اسم/موبايل/محافظة/منطقة/عنوان). اطلب من العميل إعادة الحجز بالعنوان الكامل.",
      },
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

  const adminNote = [
    `شراء جماعي — حجز ${order.id}`,
    `عربون مدفوع: ${order.depositAmount} ج.م`,
    `إجمالي الحملة: ${order.lineTotal} ج.م`,
    `متبقي COD: ${order.codAmount} ج.م`,
    order.orderNote,
    order.customerNote ? `ملاحظة العميل: ${order.customerNote}` : null,
  ]
    .filter(Boolean)
    .join(" | ");

  const created = await createToolianoOrder({
    name: customerName,
    phone,
    governorate,
    area,
    address,
    note: adminNote,
    paymentMethod: "cod",
    totalOverride: order.codAmount,
    items: [
      {
        productId: submission.wooProductId && submission.wooProductId > 0 ? submission.wooProductId : 0,
        quantity: order.quantity,
        price: String(order.unitGroupPrice),
        name: submission.productName,
      },
    ],
  });

  if (!created.ok) {
    return NextResponse.json({ message: created.message }, { status: 500 });
  }

  await prisma.$transaction([
    prisma.gbGroupBuyOrder.update({
      where: { id },
      data: {
        status: GB_ORDER_STATUS.RESERVED_COD,
        toolianoOrderId: created.order.id,
      },
    }),
    prisma.gbProductSubmission.update({
      where: { id: order.submissionId },
      data: { reservedQuantity: { increment: order.quantity } },
    }),
  ]);

  return NextResponse.json({
    ok: true,
    message: "تم تأكيد العربون وخصم الكمية وإنشاء طلب في لوحة الأدمن.",
    toolianoOrderId: created.order.id,
    orderNumber: created.order.orderNumber,
  });
}
